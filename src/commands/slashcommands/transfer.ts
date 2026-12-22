import {
    ActionRowBuilder,
    CategoryChannel,
    ChannelType,
    CommandInteraction,
    discordSort,
    GuildTextBasedChannel,
    MessageComponentInteraction,
    NewsChannel,
    PrivateThreadChannel,
    PublicThreadChannel,
    SlashCommandBuilder,
    StringSelectMenuBuilder,
    TextChannel,
    VoiceChannel,
} from "discord.js";
import { SlashCommand } from "../../structures/SlashCommand";
import transferButton from "../../components/buttons/transfer";
import transferList from "../../components/selectmenu/transferList";
import { reply } from "../../utils/Reply";
import { buttonToRow } from "../../utils/ButtonToRow";
import { arraySplit } from "../../utils/ArraySplit";

const OPTION_NAME_DESTINATION = "転送先";

export default new SlashCommand({
    data: new SlashCommandBuilder()
        .setName("transfer")
        .setDescription("メッセージを転送するボタンを作成します")
        .setDMPermission(false)
        .setDefaultMemberPermissions(0)
        .addChannelOption(option =>
            option
                .setName(OPTION_NAME_DESTINATION)
                .setDescription("転送先のチャンネルを選択してください")
                .addChannelTypes(
                    ChannelType.GuildText,
                    ChannelType.GuildAnnouncement,
                    ChannelType.PublicThread,
                    ChannelType.PrivateThread
                )
                .setRequired(false)
        ) as SlashCommandBuilder,

    execute: async ({ interaction, args }) => {
        const destination = args.getChannel<
            ChannelType.GuildText | ChannelType.GuildAnnouncement | ChannelType.PublicThread | ChannelType.PrivateThread
        >(OPTION_NAME_DESTINATION) as TextChannel | NewsChannel | PublicThreadChannel | PrivateThreadChannel;

        // 転送先が選択されている場合
        if (destination) {
            await sendTransferMessage(interaction, [destination]);
            return;
        }

        //転送先が選択されていない場合
        const channels = getTransferCandidates(interaction.channel as GuildTextBasedChannel);
        if (!channels) return;
        await replyWithMenus(interaction, "転送先のチャンネルを選択してください", transferList.build(channels));
    },
});

// 転送先の候補 (同じカテゴリー内のテキストチャンネル)
export const getTransferCandidates = (channel: GuildTextBasedChannel) => {
    const category = channel.parent?.parent ?? (channel.parent as CategoryChannel | undefined);
    const channels = (category?.children.cache ?? channel.guild?.channels.cache.filter(ch => !ch.parent))?.filter(
        (channel): channel is TextChannel | NewsChannel | VoiceChannel => channel.isTextBased()
    );
    if (!channels) return undefined;
    return [...discordSort(channels).values()];
};

// セレクトメニューを送信する (メニューが5行を超える場合は分けて送信)
export const replyWithMenus = async (
    interaction: CommandInteraction | MessageComponentInteraction,
    content: string,
    components: ActionRowBuilder<StringSelectMenuBuilder>[]
) => {
    if (components.length <= 5) {
        return reply(interaction, { content, components });
    }
    const splitedComponents = arraySplit(components, 5);
    await reply(interaction, { content, components: splitedComponents[0] });
    await Promise.all(splitedComponents.slice(1).map(async component => reply(interaction, { components: component })));
};

export const buildTransferMessage = (destinations: { id: string; name?: string | null }[]) => ({
    content: `転送先: ${destinations.map(destination => `<#${destination.id}>`).join(" ")}`,
    components: buttonToRow(transferButton.build({ destinations })),
});

export const sendTransferMessage = async (
    interaction: CommandInteraction | MessageComponentInteraction,
    destinations: GuildTextBasedChannel[]
) => {
    await reply(
        interaction,
        `ボタンと転送したいメッセージに同じリアクションを付けて、転送するメッセージを選択してください`
    );
    await interaction.channel?.send(buildTransferMessage(destinations));
};
