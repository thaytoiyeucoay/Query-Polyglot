import { NextResponse } from "next/server";
import { isLlmConfigured } from "@/server/config/env";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    llmConfigured: isLlmConfigured(),
  });
}
