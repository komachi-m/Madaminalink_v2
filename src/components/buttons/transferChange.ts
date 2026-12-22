import { ButtonBuilder, ButtonStyle, GuildTextBasedChannel } from "discord.js";
import { Button } from "../../structures/Button";
import { getTransferCandidates, replyWithMenus } from "../../commands/slashcommands/transfer";
import transferChangeList from "../selectmenu/transferChangeList";
import { reply } from "../../utils/Reply";

export default new Button({
    customId: "transferChange",
    build: () => [
        new ButtonBuilder().setCustomId("transferChange").setLabel("転送先を変更").setStyle(ButtonStyle.Secondary),
    ],
    execute: async ({ interaction }) => {
        const channels = getTransferCandidates(interaction.channel as GuildTextBasedChannel);
        if (!channels || channels.length === 0) return reply(interaction, "転送先の候補が見つかりませんでした");

        await replyWithMenus(
            interaction,
            "新しい転送先のチャンネルを選択してください(複数選択できます)",
            transferChangeList.build(channels, interaction.message)
        );
    },
});
