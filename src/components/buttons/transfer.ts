import {
    ButtonBuilder,
    ButtonStyle,
    TextChannel,
    GuildTextBasedChannel,
    NewsChannel,
    VoiceChannel,
    TextBasedChannel,
} from "discord.js";
import { Button } from "../../structures/Button";
import { fetchAllMessages } from "../../utils/FetchAllMessages";
import { getFirstButtonCustomId } from "../../utils/getFirstButtonCustomId";
import { getTransferDestinationIds } from "../../utils/getTransferDestinationIds";
import { LimitLength } from "../../utils/LimitLength";
import { reply } from "../../utils/Reply";
import { transferMessage } from "../../utils/transferMessage";

export default new Button({
    customId: "transfer",
    // 転送先は、メッセージ本文のチャンネルメンションから取得する (人数に上限なし)
    build: ({ destinations }: { destinations: { id: string; name?: string | null }[] }) => [
        new ButtonBuilder()
            .setCustomId("transfer")
            .setLabel(
                destinations.length === 1
                    ? `「#${LimitLength(destinations[0].name ?? "", 32)}」へ転送`
                    : `${destinations.length}件のチャンネルへ転送`
            )
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("transferChange").setLabel("転送先を変更").setStyle(ButtonStyle.Secondary),
    ],
    execute: async ({ interaction }) => {
        await interaction.deferReply({ ephemeral: true });

        const destinations: GuildTextBasedChannel[] = getTransferDestinationIds(interaction.message)
            .map(id => interaction.guild?.channels.cache.get(id))
            .filter((channel): channel is NewsChannel | TextChannel | VoiceChannel => channel?.isTextBased() ?? false);
        if (destinations.length === 0) return reply(interaction, "転送先のチャンネルが見つかりませんでした");

        interaction.channel?.messages.cache.clear();
        const reactions = (await interaction.message.fetch()).reactions.cache;

        const messages = (await fetchAllMessages(interaction.channel as TextBasedChannel))
            .reverse()
            .filter(message => !getFirstButtonCustomId(message)?.startsWith("transfer"));

        if (!messages) return;

        let count = 0;
        for await (const message of messages.values()) {
            const keys = message.reactions.cache.keys();
            if (reactions.hasAny(...keys)) {
                await Promise.all(
                    destinations.map(async destination => transferMessage(message, destination, { noReaction: true }))
                );
                count++;
            }
        }
        if (count > 0) await reply(interaction, `${count}件のメッセージを転送しました`);
        else await reply(interaction, "転送するメッセージがありませんでした");
    },
});
