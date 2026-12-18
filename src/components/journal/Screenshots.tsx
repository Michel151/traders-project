"use client";

import { useEffect, useRef, useState } from "react";
import { deleteImage, getImage, putImage } from "@/lib/screenshots";

/** Screenshot gallery for one trade: paste (Ctrl+V), drop or pick images. Stored in IndexedDB. */
export default function Screenshots({ ids, onChange }: { ids: string[]; onChange: (ids: string[]) => void }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const idsRef = useRef(ids);
  useEffect(() => {
    idsRef.current = ids;
  }, [ids]);

  useEffect(() => {
    let alive = true;
    const made: string[] = [];
    Promise.all(ids.map(async (id) => [id, await getImage(id).catch(() => undefined)] as const)).then((pairs) => {
      if (!alive) return;
      const next: Record<string, string> = {};
      for (const [id, blob] of pairs) {
        if (!blob) continue;
        const u = URL.createObjectURL(blob);
        made.push(u);
        next[id] = u;
      }
      setUrls(next);
    });
    return () => {
      alive = false;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [ids]);

  async function addFiles(files: Iterable<File>) {
    const added: string[] = [];
    for (const f of files) if (f.type.startsWith("image/")) added.push(await putImage(f));
    if (added.length) onChange([...idsRef.current, ...added]);
  }

  // Paste anywhere on the page
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (files.length) {
        e.preventDefault();
        addFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- addFiles reads the latest ids through a ref
  }, []);

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          addFiles(e.dataTransfer.files);
        }}
        className={`grid grid-cols-2 gap-2 rounded-lg border border-dashed p-2 md:grid-cols-3 ${over ? "border-emerald-500 bg-emerald-950/30" : "border-zinc-800"}`}
      >
        {ids.map((id) => (
          <div key={id} className="group relative aspect-video overflow-hidden rounded border border-zinc-800 bg-zinc-900">
            {urls[id] ? (
              // eslint-disable-next-line @next/next/no-img-element -- local blob URL
              <img src={urls[id]} alt="Trade screenshot" className="h-full w-full cursor-zoom-in object-cover" onClick={() => setOpen(id)} />
            ) : (
              <div className="grid h-full place-items-center text-xs text-zinc-600">Missing image</div>
            )}
            <button
              onClick={() => {
                deleteImage(id).catch(() => {});
                onChange(ids.filter((x) => x !== id));
              }}
              title="Delete screenshot"
              className="absolute right-1 top-1 rounded bg-black/70 px-1.5 text-xs text-zinc-300 hover:text-red-400"
            >
              ×
            </button>
          </div>
        ))}
        <button
          onClick={() => input.current?.click()}
          className="flex aspect-video flex-col items-center justify-center rounded border border-zinc-800 text-xs text-zinc-500 hover:border-emerald-600 hover:text-zinc-200"
        >
          <span className="text-lg">+</span>
          Add screenshot
          <span className="text-[10px] text-zinc-600">or paste (Ctrl+V) / drop here</span>
        </button>
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) addFiles([...e.target.files]);
            e.target.value = "";
          }}
        />
      </div>
      {open && urls[open] && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-6" onClick={() => setOpen(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob URL */}
          <img src={urls[open]} alt="Trade screenshot" className="max-h-full max-w-full rounded" />
        </div>
      )}
    </div>
  );
}
