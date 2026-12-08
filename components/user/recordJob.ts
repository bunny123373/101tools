"use client";

import { addHistory, type HistoryEntry } from "@/lib/user/store";
import type { ProcessingMode, Tool } from "@/lib/tools/types";
import { auth } from "@/lib/firebase/client";
import { saveHistoryEntryToCloud } from "@/lib/firebase/db";

/**
 * Records a completed (or failed) job to the local processing history and,
 * when signed in with a verified Google account, mirrors the metadata-only
 * record to Firebase Firestore.
 *
 * Privacy: only metadata is stored — the tool id, file *name*, counts and byte
 * sizes. File contents and any text the visitor typed are never persisted, and
 * nothing is uploaded. This is the "browser tools store metadata only" rule
 * from the product spec, enforced in one place.
 */
export function recordJob(
  tool: Pick<Tool, "id" | "category" | "processing">,
  input: {
    status: HistoryEntry["status"];
    fileName?: string;
    fileCount?: number;
    inputBytes?: number;
    outputBytes?: number;
    outputName?: string;
    errorMessage?: string;
  },
): void {
  if (typeof window === "undefined") return;
  try {
    const entry = addHistory({
      toolId: tool.id,
      category: tool.category,
      processing: tool.processing as ProcessingMode,
      fileName: input.fileName,
      fileCount: input.fileCount ?? 1,
      inputBytes: input.inputBytes,
      outputBytes: input.outputBytes,
      outputName: input.outputName,
      status: input.status,
      errorMessage: input.errorMessage,
    });

    const user = auth.currentUser;
    if (user && user.emailVerified) {
      void saveHistoryEntryToCloud(user, {
        id: entry.id,
        toolId: entry.toolId,
        category: entry.category,
        processing: entry.processing,
        status: entry.status,
        fileCount: entry.fileCount,
        fileName: entry.fileName,
        inputBytes: entry.inputBytes,
        outputBytes: entry.outputBytes,
      }).catch(() => {
        // Error already logged by handleFirestoreError; never break tool UX.
      });
    }
  } catch {
    // A full quota must never break the tool that just succeeded.
  }
}
