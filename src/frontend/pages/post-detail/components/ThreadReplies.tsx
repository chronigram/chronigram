import { useState } from "react";

import type { CommentView } from "@/backend/modules/comments/model";
import { useThreadReplies } from "@/frontend/api/comments/query/useThreadReplies";
import { apiErrorMessage } from "@/frontend/lib/api-error";

import { ReplyRow } from "./ReplyRow";

export function ThreadReplies({
  root,
  currentUserId,
  isAdmin,
  onReply,
  onDelete
}: {
  root: CommentView;
  currentUserId?: string;
  isAdmin: boolean;
  onReply: (target: { commentId: string; username: string }) => void;
  onDelete: (target: { id: string; parentId: string | null }) => void;
}) {
  const [userExpanded, setUserExpanded] = useState(false);

  const thread = useThreadReplies(root.id, userExpanded);
  const hasThreadCache = Boolean(thread.data && thread.data.pages.length > 0);
  const expanded = userExpanded || hasThreadCache;

  if (expanded && thread.isError) {
    if ((thread.error as { status?: number })?.status === 404) {
      return null;
    }
    return (
      <div className="mt-3 ml-7 flex items-center gap-2 border-l pl-3 text-xs text-muted-foreground">
        <span>{apiErrorMessage(thread.error, "Couldn't load replies")}</span>
        <button
          type="button"
          className="font-medium text-foreground hover:underline"
          onClick={() => thread.refetch()}
        >
          Try again
        </button>
      </div>
    );
  }

  if (expanded && thread.isPending) {
    return (
      <div className="mt-3 ml-7 border-l pl-3">
        <p className="text-xs text-muted-foreground">Loading replies…</p>
      </div>
    );
  }

  const rendered = expanded
    ? (thread.data?.pages.flatMap(p => p.items) ?? [])
    : [];

  const showExpander = !expanded
    ? root.replyCount > 0
    : Boolean(thread.hasNextPage);
  const threadTotal = thread.data?.pages[0]?.total ?? root.replyCount;
  const remaining = Math.max(1, threadTotal - rendered.length);

  if (rendered.length === 0 && !showExpander) {
    return null;
  }

  return (
    <div className="mt-3 ml-7 flex flex-col gap-3 border-l pl-3">
      {rendered.length > 0 && (
        <ul className="flex flex-col gap-3">
          {rendered.map(reply => (
            <li
              key={reply.id}
              data-comment-id={reply.id}
              className="scroll-mt-16 scroll-mb-24 md:scroll-mt-0 md:scroll-mb-0"
            >
              <ReplyRow
                reply={reply}
                replies={rendered}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
                onReply={onReply}
                onDelete={onDelete}
              />
            </li>
          ))}
        </ul>
      )}
      {showExpander && (
        <button
          type="button"
          className="self-start text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
          disabled={thread.isFetchingNextPage}
          onClick={() => {
            setUserExpanded(true);
            if (expanded) {
              void thread.fetchNextPage();
            }
          }}
        >
          {thread.isFetchingNextPage
            ? "Loading…"
            : !expanded
              ? `View ${root.replyCount} repl${root.replyCount === 1 ? "y" : "ies"}`
              : `View ${remaining} more repl${remaining === 1 ? "y" : "ies"}`}
        </button>
      )}
    </div>
  );
}
