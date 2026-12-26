import type { Metadata } from "next";
import { AiPlatformShell } from "@/components/ai-platform/AiPlatformShell";

export const metadata: Metadata = {
  title: "AI Platform & BYOK Ecosystem",
  description:
    "Connect Google Gemini, Groq, OpenRouter, Hugging Face, and Cloudflare Workers AI with Bring Your Own Key security and custom REST API plugins.",
};

export default function AiPlatformLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AiPlatformShell>{children}</AiPlatformShell>;
}
