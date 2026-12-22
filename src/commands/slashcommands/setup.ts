import {
    Guild,
    SlashCommandBuilder,
    GuildMember,
    ChannelType,
    PermissionFlagsBits,
    OverwriteResolvable,
    CategoryChannel,
    Role,
} from "discord.js";
import { SlashCommand } from "../../structures/SlashCommand";
import { reply } from "../../utils/Reply";

export default new SlashCommand({
    data: new SlashCommandBuilder()
        .setName("setup")
        .setDescription("新規プレイ用のカテゴリーを作成します")
        .setDMPermission(false)
        .setDefaultMemberPermissions(0)
        .addStringOption(option => option.setName("シナリオ名").setDescription("シナリオ名").setRequired(true))
        .addStringOption(option =>
            option
                .setName("pl名")
                .setDescription("PL名をスペース区切りで入力してください(例: A男 B子 C様 D殿)")
                .setRequired(true)
        )
        .addStringOption(option =>
            option
                .setName("済ロールを作成")
                .setDescription("「済_シナリオ名」のロールを作成するかどうか(チャンネルへの割り当てはありません)")
                .setRequired(true)
                .addChoices({ name: "はい", value: "true" }, { name: "いいえ", value: "false" })
        )
        .addRoleOption(option =>
            option
                .setName("ロールの作成位置")
                .setDescription("指定したロールの下に新規ロール作成します")
                .setRequired(false)
        ) as SlashCommandBuilder,

    execute: async ({ interaction, args }) => {
        const guild = interaction.guild as Guild;
        const Bot = guild.members.me as GuildMember;
        const everyone = guild.roles.everyone;
        const title = args.getString("シナリオ名", true);
        const plNames = args
            .getString("pl名", true)
            .split(/[ \u3000,、]/)
            .filter(name => name.length > 0);
        const isCreateClearedRole = args.getString("済ロールを作成", true) === "true";
        const { position } = args.getRole("ロールの作成位置") ?? everyone;

        if (plNames.length === 0) return reply(interaction, "PL名を入力してください");

        // カテゴリー内のチャンネル数: 連絡, 共通情報, 解説, GM壁打ち + PL用チャンネル
        const channelsInCategory = 4 + plNames.length;
        if (channelsInCategory >= 50) return reply(interaction, "カテゴリーに入り切りません\nPL数を減らしてください");

        // 3秒以内に応答しないとインタラクションが失効するため、API呼び出しより先に保留する
        await interaction.deferReply({ ephemeral: true });

        // カテゴリ + カテゴリー内のチャンネル
        // スレッドはチャンネル数の上限に含まれないため除外する
        const channelCount = guild.channels.cache.filter(channel => !channel.isThread()).size;
        if (1 + channelsInCategory + channelCount > 500) {
            const error = new Error("Maximum number of guild channels reached (500)") as any;
            error.code = 30013;
            throw error;
        }

        // ロール(権限はDiscordの新規ロールのデフォルトのまま)
        const scenarioRole = await guild.roles.create({ name: title, position });
        const spectatorRole = await guild.roles.create({ name: `観戦_${title}`, position });
        const plRoles: Role[] = [];
        for (const name of plNames) {
            plRoles.push(await guild.roles.create({ name, position }));
        }
        if (isCreateClearedRole) {
            await guild.roles.create({ name: `済_${title}`, position });
        }

        const invisible = {
            // 見れない
            deny: [PermissionFlagsBits.ViewChannel],
        };
        const readOnly = {
            // 見れるし、リアクションもできるが、書き込めない
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.AddReactions,
            ],
            deny: [
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.CreatePublicThreads,
                PermissionFlagsBits.CreatePrivateThreads,
                PermissionFlagsBits.SendMessagesInThreads,
            ],
        };
        const writable = {
            // 書き込める
            allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.AddReactions,
            ],
        };

        const defaultPerm: OverwriteResolvable[] = [
            { id: everyone.id, ...invisible },
            { id: Bot.id, ...writable },
        ];

        const category = await guild.channels.create({
            name: title,
            type: ChannelType.GuildCategory,
            permissionOverwrites: defaultPerm,
        });

        const createTextChannel = (name: string, permissions: OverwriteResolvable[]) =>
            guild.channels.create({
                name,
                type: ChannelType.GuildText,
                parent: category as CategoryChannel,
                permissionOverwrites: [...defaultPerm, ...permissions],
            });

        // 並び順を保つため、1つずつ順番に作成する
        await createTextChannel("連絡", [{ id: scenarioRole.id, ...writable }]);
        await createTextChannel("共通情報", [{ id: scenarioRole.id, ...readOnly }]);
        await createTextChannel("解説", [{ id: spectatorRole.id, ...readOnly }]);

        for (const [i, name] of plNames.entries()) {
            await createTextChannel(name, [
                { id: plRoles[i].id, ...writable },
                { id: spectatorRole.id, ...writable },
            ]);
        }

        await createTextChannel("GM壁打ち", [{ id: spectatorRole.id, ...readOnly }]);

        await reply(interaction, `「${title}」の作成が完了しました`);
    },
});
