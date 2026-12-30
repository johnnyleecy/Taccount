import { DraftsManager } from "@/components/drafts-manager";

export const metadata = { title: "未入帳草稿 — 公家 T Account" };

export default function DraftsPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">未入帳草稿（只存呢部機）</h1>
      <DraftsManager />
    </div>
  );
}
