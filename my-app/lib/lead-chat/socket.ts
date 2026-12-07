import { BASE_URL } from "@/lib/base-url";

/** Hub socket for sending and receiving lead-chat messages. Path is `/v1/ws/lead-chat` on the Project-ERP host. */
export function leadChatWebSocketUrl(): string {
  const url = new URL(BASE_URL);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/v1/ws/lead-chat";
  url.search = "";
  url.hash = "";
  return url.toString();
}
