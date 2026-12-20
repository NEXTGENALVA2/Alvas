import { ChatView } from "@/features/inbox/chat-view";

export default async function ChatPage({ params }: PageProps<"/messages/[id]">) {
  const { id } = await params;
  return <ChatView key={id} id={id} />;
}
