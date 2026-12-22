import { ActionRowBuilder, GuildTextBasedChannel, StringSelectMenuBuilder } from "discord.js";
import { SelectMenu } from "../../structures/SelectMenu";
import { arraySplit } from "../../utils/ArraySplit";
import { sendTransferMessage } from "../../commands/slashcommands/transfer";

export default new SelectMenu({
    customId: "transferList",
    build: (channels: GuildTextBasedChannel[]) =>
        arraySplit(channels, 25).map((channels, index) =>
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId(`transferList:${index}`)
                    .setPlaceholder(`転送先を選択 (ページ${index + 1})`)
                    .setMinValues(1)
                    .setMaxValues(channels.length)
                    .addOptions(
                        channels.map(channel => ({
                            label: channel.name,
                            value: channel.id,
                        }))
                    )
            )
        ),
    execute: async ({ interaction }) => {
        // 選んだチャンネルをまとめて、1つの転送ボタンにする
        const destinations = interaction.values
            .map(id => interaction.guild?.channels.cache.get(id))
            .filter((channel): channel is GuildTextBasedChannel => channel?.isTextBased() ?? false);
        if (destinations.length === 0) return;
        await sendTransferMessage(interaction, destinations);
    },
});
