import { ActionRowBuilder, GuildTextBasedChannel, Message, StringSelectMenuBuilder } from "discord.js";
import { SelectMenu } from "../../structures/SelectMenu";
import { arraySplit } from "../../utils/ArraySplit";
import { getFirstButtonCustomId } from "../../utils/getFirstButtonCustomId";
import { buildTransferMessage } from "../../commands/slashcommands/transfer";

export default new SelectMenu({
    customId: "transferChangeList",
    build: (channels: GuildTextBasedChannel[], message: Message) =>
        arraySplit(channels, 25).map((channels, index) =>
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId(`transferChangeList:${message.id}:${index}`)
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
    execute: async ({ interaction, args }) => {
        const [messageId] = args;
        const message = await interaction.channel?.messages.fetch(messageId).catch(() => undefined);

        // 転送ボタンのメッセージが見つからない場合
        if (
            !message ||
            message.author.id !== interaction.client.user?.id ||
            !getFirstButtonCustomId(message)?.startsWith("transfer")
        ) {
            return interaction.update({
                content: "転送ボタンが見つかりませんでした",
                components: [],
            });
        }

        const destinations = interaction.values
            .map(id => interaction.guild?.channels.cache.get(id))
            .filter((channel): channel is GuildTextBasedChannel => channel?.isTextBased() ?? false);
        if (destinations.length === 0) {
            return interaction.update({
                content: "転送先のチャンネルが見つかりませんでした",
                components: [],
            });
        }

        // リアクションはそのままに、転送先だけを書き換える
        await message.edit(buildTransferMessage(destinations));
        await interaction.update({
            content: `転送先を変更しました\n${destinations.map(destination => `<#${destination.id}>`).join(" ")}`,
            components: [],
        });
    },
});
