// src/msal/graphEmail.ts
import { getGraphAccessToken } from "./getGraphToken";

export type EmailAttachment = { name: string; contentType: string; contentBytes: string }; // contentBytes = base64

// Graph giới hạn dung lượng request gửi mail trực tiếp, nên chặn sớm với thông báo rõ ràng
const MAX_ATTACHMENT_BASE64 = 3_000_000;

export async function sendGraphEmail(
  toAddresses: string[],
  ccAddresses: string[],
  subject: string,
  bodyHtml: string,
  attachments: EmailAttachment[] = []
) {
  const total = attachments.reduce((n, a) => n + a.contentBytes.length, 0);
  if (total > MAX_ATTACHMENT_BASE64) {
    throw new Error(`Tệp đính kèm quá lớn (${(total * 0.75 / 1048576).toFixed(1)} MB, tối đa khoảng 2 MB).`);
  }

  const token = await getGraphAccessToken();
  const formatRecipients = (emails: string[]) =>
    emails.map((email) => ({ emailAddress: { address: email.trim() } }));

  const message: Record<string, unknown> = {
    subject,
    body: { contentType: "HTML", content: bodyHtml },
    toRecipients: formatRecipients(toAddresses),
    ccRecipients: formatRecipients(ccAddresses),
  };
  if (attachments.length) {
    message.attachments = attachments.map((a) => ({
      "@odata.type": "#microsoft.graph.fileAttachment",
      name: a.name,
      contentType: a.contentType,
      contentBytes: a.contentBytes,
    }));
  }

  const response = await fetch("https://graph.microsoft.com/v1.0/me/sendMail", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message, saveToSentItems: true }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Graph API Error: ${response.status} ${errorText}`);
  }
}
