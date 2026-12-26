import { readMark, useReadMark } from "./readMark";

export const MAIL_READ_KEY = "luma-mail-seen-at";

export const mailRead = readMark(MAIL_READ_KEY);

export const useMailReadAt = (): number => useReadMark(mailRead);

export const isUnreadMail = (m: { receivedAt: string }, readAt: number): boolean => Date.parse(m.receivedAt) > readAt;
