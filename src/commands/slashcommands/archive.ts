import {
    AttachmentBuilder,
    CategoryChannel,
    ChannelType,
    Collection,
    discordSort,
    escapeMarkdown,
    EmbedBuilder,
    EmbedType,
    GuildEmoji,
    GuildTextBasedChannel,
    Message,
    MessageFlags,
    MessageReaction,
    MessageType,
    Poll,
    PollAnswer,
    PartialPollAnswer,
    SlashCommandBuilder,
    TextChannel,
    ThreadChannel,
    Webhook,
    WebhookMessageCreateOptions,
} from "discord.js";
import { SlashCommand } from "../../structures/SlashCommand";
import { fetchAllMessages } from "../../utils/FetchAllMessages";
import { reply } from "../../utils/Reply";
import { arraySplit } from "../../utils/ArraySplit";
import { splitMessage } from "../../utils/SplitMessage";
import { isEmptyText } from "../../utils/isEmptyMessage";
import { LimitLength } from "../../utils/LimitLength";
import { MyConstants } from "../../constants/constants";

const MAX_SEND_RETRIES = 3;
const MAX_CONTENT_LENGTH = 1900; // 本文の1通あたりの上限 (末尾の日時・リアクション行の分を残す)
const MAX_FOOTER_LENGTH = 300;
const WEBHOOK_NAME = "マダミナリンク アーカイブ";

// アーカイブ対象のメッセージ (参加通知やピン留め通知などのシステムメッセージは除く)
const ARCHIVABLE_TYPES = [
    MessageType.Default,
    MessageType.Reply,
    MessageType.ChatInputCommand,
    MessageType.ContextMenuCommand,
];

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// 一時的なエラー(CDNからの添付ファイル取得時のソケットエラーなど)をリトライで吸収する
const sendToThread = async (
    webhook: Webhook,
    thread: ThreadChannel,
    options: WebhookMessageCreateOptions
): Promise<boolean> => {
    for (let attempt = 1; attempt <= MAX_SEND_RETRIES; attempt++) {
        try {
            await webhook.send({
                ...options,
                threadId: thread.id,
                allowedMentions: { parse: [] }, // メンションで通知を飛ばさない
                flags: MessageFlags.SuppressNotifications,
            });
            return true;
        } catch (e: any) {
            if (e.code == 40005) return false; // Request entity too large
            if (attempt == MAX_SEND_RETRIES) {
                // eslint-disable-next-line no-console
                console.error("メッセージの保存に失敗しました", e);
                return false;
            }
            await sleep(1000 * attempt);
        }
    }
    return false;
};

export default new SlashCommand({
    data: new SlashCommandBuilder()
        .setName("archive")
        .setDescription("チャンネルをスレッドにして保存します")
        .setDMPermission(false)
        .setDefaultMemberPermissions(0)
        .addChannelOption(option =>
            option
                .setName("保存するカテゴリ")
                .addChannelTypes(ChannelType.GuildText, ChannelType.GuildCategory)
                .setDescription("保存するカテゴリ")
                .setRequired(true)
        )
        .addChannelOption(option =>
            option
                .addChannelTypes(ChannelType.GuildText)
                .setName("保存先")
                .setDescription("保存先のチャンネル")
                .setRequired(false)
        ) as SlashCommandBuilder,

    execute: async ({ interaction, args }) => {
        const progressMessage = await reply(interaction, "処理を実行中です...");

        const targetCategory = args.getChannel<ChannelType.GuildCategory | ChannelType.GuildText>(
            "保存するカテゴリ",
            true
        );

        const logChannel =
            args.getChannel<ChannelType.GuildText>("保存先") ??
            (await interaction.guild?.channels.create({
                name: `ログ ${targetCategory.name}`.substring(0, 100),
                type: ChannelType.GuildText,
                permissionOverwrites: targetCategory.permissionOverwrites.cache,
            }));

        if (!logChannel) {
            return reply(interaction, {
                content: "保存先のチャンネルが見つかりません",
                ephemeral: true,
            });
        }

        const children =
            targetCategory instanceof CategoryChannel
                ? discordSort(
                      targetCategory.children.cache.filter((ch): ch is TextChannel => ch.type === ChannelType.GuildText)
                  )
                : new Collection<string, TextChannel>([[targetCategory.id, targetCategory]]);
        if (children.size == 0) {
            return reply(interaction, {
                content: "保存するチャンネルがありません",
                ephemeral: true,
            });
        }

        // 元の投稿者の名前とアイコンで投稿するため、保存先チャンネルにWebhookを作成する
        let webhook: Webhook;
        try {
            webhook = await logChannel.createWebhook({ name: WEBHOOK_NAME });
        } catch (e) {
            return reply(interaction, {
                content: "Webhookを作成できませんでした。botに「ウェブフックの管理」権限があるか確認してください",
                ephemeral: true,
            });
        }

        try {
            const descriptions = await Promise.all(
                children.map(async child => {
                    let description = "";

                    description += await RunArchive(child, logChannel, webhook);

                    const threads = await fetchAllThreads(child);
                    if (threads.size > 0) {
                        const threadDescription = await Promise.all(
                            threads.map(thread => RunArchive(thread, logChannel, webhook))
                        );
                        description += `\n${threadDescription.join("\n")}`;
                    }
                    return description;
                })
            );

            const descriptionsConcat: string[][] = arraySplit(
                splitMessage(descriptions.join("\n"), { maxLength: 2000 }),
                10
            );

            for await (const descriptions of descriptionsConcat) {
                await logChannel.send({
                    embeds: descriptions.map((description, index) => {
                        const embedBuilder = new EmbedBuilder()
                            .setColor(MyConstants.color.embed_background)
                            .setDescription(description);
                        if (index == 0) {
                            embedBuilder.setTitle(targetCategory.name);
                        }
                        return embedBuilder;
                    }),
                    flags: MessageFlags.SuppressNotifications,
                });
            }
        } finally {
            await webhook.delete().catch(() => {});
        }

        if (progressMessage) {
            await progressMessage.delete();
        }
        await reply(interaction, `「${targetCategory.name}」の保存が完了しました`);
    },
});

const RunArchive = async (
    source: GuildTextBasedChannel,
    destination: TextChannel,
    webhook: Webhook
): Promise<string> => {
    const messages = [...(await fetchAllMessages(source)).reverse().values()];
    const destinationThread = await destination.threads.create({
        name: source.name,
    });

    // 並び順を保つため、1件ずつ順番に投稿する
    for (const message of messages) {
        await archiveMessage(webhook, destinationThread, message);
    }

    (await destinationThread.fetchStarterMessage())?.delete().catch(() => {});
    await destinationThread.setArchived(true);

    return (source.isThread() ? "┗" : "") + `[_#_ ${destinationThread.name}](${destinationThread.url})`;
};

// 元の投稿者の名前とアイコンで、メッセージを再現して投稿する
const archiveMessage = async (webhook: Webhook, thread: ThreadChannel, message: Message) => {
    if (!ARCHIVABLE_TYPES.includes(message.type)) return;

    const authorName = message.member?.displayName || message.author.globalName || message.author.username;
    const username = toWebhookUsername(authorName);
    const avatarURL = (message.member ?? message.author).displayAvatarURL({
        extension: "png",
        size: 128,
    });

    // 本文 (スタンプは画像を再現できないため名前で代用、投票は結果を文字にして残す)
    const stickers = message.stickers.map(sticker => `[スタンプ: ${sticker.name}]`);
    const poll = message.poll ? await pollToText(message.poll, message) : undefined;
    const body = [message.content, poll?.text, ...stickers].filter(text => text && !isEmptyText(text)).join("\n");

    // 添付ファイル
    const [files, largeFiles] = message.attachments.partition(attachment => attachment.size <= MyConstants.maxFileSize);
    const attachments = files.map(
        file =>
            new AttachmentBuilder(file.url, {
                name: file.name,
                description: file.description ?? undefined,
            })
    );

    // 元の埋め込み (URLのプレビューは本文から自動で作られるため、botなどが作ったものだけ)
    const embeds = message.embeds
        .filter(embed => embed.data.type === undefined || embed.data.type === EmbedType.Rich)
        .map(embed => EmbedBuilder.from(embed));

    // 送るものがない場合は飛ばす
    if (isEmptyText(body) && attachments.length == 0 && embeds.length == 0 && largeFiles.size == 0) return;

    // 末尾の小さな文字: 日時、リアクション、添付できなかったファイル
    const footerLines = [
        `-# ${[
            [...(poll?.status ?? []), dateToTimestamp(message.createdAt)].join(" · "),
            reactionsToText(message.reactions.cache),
        ]
            .filter(text => !isEmptyText(text))
            .join("　")}`,
    ];
    if (largeFiles.size > 0) {
        footerLines.push(
            `-# 容量が大きいため添付できなかったファイル: ${largeFiles.map(file => file.name).join(", ")}`
        );
    }
    const footer = LimitLength(footerLines.join("\n"), MAX_FOOTER_LENGTH);

    // 2000文字を超えないように分割 (添付ファイルと埋め込みは最後の1通につける)
    const chunks = isEmptyText(body) ? [] : splitMessage(body, { maxLength: MAX_CONTENT_LENGTH });
    const last = chunks.pop();
    for (const chunk of chunks) {
        await sendToThread(webhook, thread, {
            username,
            avatarURL,
            content: chunk,
        });
    }

    const content = isEmptyText(last ?? "") ? footer : `${last}\n${footer}`;
    const sent = await sendToThread(webhook, thread, {
        username,
        avatarURL,
        content,
        embeds,
        files: attachments,
    });

    // 添付ファイルの保存に失敗しても、本文は残して処理を続ける
    if (!sent && attachments.length > 0) {
        await sendToThread(webhook, thread, {
            username,
            avatarURL,
            content: `${content}\n-# ⚠️ 添付ファイルの保存に失敗しました`,
            embeds,
        });
    }
};

// 投票の結果を文字にする (質問、選択肢ごとの票数と投票した人、選択方法と終了状態)
const pollToText = async (poll: Poll, message: Message) => {
    const lines = [`**投票: ${escapeMarkdown(poll.question.text ?? "")}**`];

    for (const answer of poll.answers.values()) {
        const emoji = answer.emoji && !answer.emoji.id ? `${answer.emoji.name} ` : "";
        const voters = answer.voteCount > 0 ? await fetchPollVoterNames(answer, message) : [];
        const voterText = voters.length > 0 ? ` (${voters.map(name => escapeMarkdown(name)).join(", ")})` : "";
        lines.push(`・${emoji}${escapeMarkdown(answer.text ?? "")} — ${answer.voteCount}票${voterText}`);
    }

    const isFinished = poll.resultsFinalized || (poll.expiresAt !== null && poll.expiresAt < new Date());
    const status = [poll.allowMultiselect ? "複数選択可" : "1つだけ選択", isFinished ? "終了済み" : "投票中"];

    return { text: lines.join("\n"), status };
};

// 投票した人の表示名を取得する (取得できなかった場合は空)
const fetchPollVoterNames = async (answer: PollAnswer | PartialPollAnswer, message: Message): Promise<string[]> => {
    try {
        const users = await answer.voters.fetch({ limit: 100 });
        return users.map(
            user => message.guild?.members.cache.get(user.id)?.displayName ?? user.globalName ?? user.username
        );
    } catch (e) {
        return [];
    }
};

// Webhookの名前に使えない文字列("discord", "clyde")を避ける
const toWebhookUsername = (name: string) => {
    const safe = name.replace(/(discord|clyde)/gi, match => `${match[0]}\u200b${match.slice(1)}`);
    return safe.slice(0, 80).trim() || "unknown";
};

const dateToTimestamp = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    return `${year}/${month}/${day} ${hour}:${minute}`;
};

const reactionsToText = (reactions: Collection<string, MessageReaction>) => {
    return reactions
        .map(reaction => {
            const { emoji, count } = reaction;
            //idが存在する場合はカスタム絵文字
            if (emoji.id) {
                return emoji instanceof GuildEmoji ? `${emoji} ${count}` : ""; //絵文字がサーバーにない場合は空文字
            } else {
                return `${emoji} ${count}`;
            }
        })
        .filter(text => text)
        .join(" ");
};

const fetchAllThreads = async (channel: TextChannel) => {
    const activeThreads = await channel.threads.fetchActive();
    const archivedPublicThreads = await channel.threads.fetchArchived({
        type: "public",
        fetchAll: true,
    });
    const archivedPrivateThreads = await channel.threads.fetchArchived({
        type: "private",
        fetchAll: true,
    });

    const allThreads = activeThreads.threads.concat(archivedPublicThreads.threads, archivedPrivateThreads.threads);

    return allThreads.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
};
