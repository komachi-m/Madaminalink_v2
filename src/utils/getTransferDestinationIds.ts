import { Message } from "discord.js";
import { getFirstButtonCustomId } from "./getFirstButtonCustomId";

/**
 * 転送ボタンのメッセージから、転送先チャンネルのIDを取得する
 * - 旧形式: ボタンのcustomIdに埋め込まれたID (transfer:<id>)
 * - 新形式: メッセージ本文のチャンネルメンション (<#id>)
 */
export const getTransferDestinationIds = (message: Message): string[] => {
    const [, ...args] = (getFirstButtonCustomId(message) ?? "").split(/[;:,]/);
    const idsFromCustomId = args.filter(id => id.length > 0);
    const ids =
        idsFromCustomId.length > 0
            ? idsFromCustomId
            : [...message.content.matchAll(/<#(\d+)>/g)].map(match => match[1]);
    return [...new Set(ids)];
};
