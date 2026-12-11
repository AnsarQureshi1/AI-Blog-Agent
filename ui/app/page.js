"use client";

import { useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:9000";

const SUGGESTIONS = [
  "Self-attention in transformers: mechanisms and applications",
  "Latest approaches to context engineering in LLM apps",
  "A practical guide to building production AI agents",
];

function slugify(value) {
  return (
    (value || "blog")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "blog"
  );
}

function composeMarkdown(markdown, title) {
  const body = markdown || "";
  if (body.trimStart().startsWith("# ")) return body;
  return `# ${title || "Blog"}\n\n${body}`;
}

function Dot({ state }) {
  const base =
    "mt-1.5 h-3 w-3 shrink-0 rounded-full ring-4 transition-colors duration-300";
  if (state === "done") return <span className={`${base} bg-emerald-400 ring-emerald-400/15`} />;
  if (state === "active")
    return <span className={`${base} animate-pulse bg-sky-400 ring-sky-400/20`} />;
  if (state === "error") return <span className={`${base} bg-rose-400 ring-rose-400/15`} />;
  return <span className={`${base} bg-white/15 ring-white/5`} />;
}

function Step({ label, detail, state, children }) {
  return (
    <li className="flex gap-3">
      <Dot state={state} />
      <div className="min-w-0 pb-5">
        <p
          className={`text-sm font-medium ${
            state === "pending" ? "text-white/35" : "text-white/90"
          }`}
        >
          {label}
        </p>
        {detail && <p className="text-xs text-white/45">{detail}</p>}
        {children}
      </div>
    </li>
  );
}

export default function Home() {
  const [topic, setTopic] = useState("");
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [mode, setMode] = useState(null);
  const [needsResearch, setNeedsResearch] = useState(null);
  const [sources, setSources] = useState(null);
  const [plan, setPlan] = useState(null);
  const [completedIds, setCompletedIds] = useState([]);
  const [imageInfo, setImageInfo] = useState(null);
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef(null);

  const running = status === "running";

  function reset() {
    if (abortRef.current) abortRef.current.abort();
    abortRef.current = null;
    setStatus("idle");
    setError("");
    setMode(null);
    setNeedsResearch(null);
    setSources(null);
    setPlan(null);
    setCompletedIds([]);
    setImageInfo(null);
    setResult(null);
    setCopied(false);
  }

  function applyProgress(data) {
    switch (data.stage) {
      case "router":
        setMode(data.mode || null);
        setNeedsResearch(Boolean(data.needs_research));
        break;
      case "research":
        setSources(typeof data.sources === "number" ? data.sources : 0);
        break;
      case "orchestrator":
        setPlan({
          title: data.title || null,
          sections: data.sections || [],
          sectionCount: data.section_count || 0,
        });
        break;
      case "worker":
        setCompletedIds((prev) =>
          Array.from(new Set([...prev, ...(data.completed_ids || [])])),
        );
        break;
      case "images_plan":
        setImageInfo((prev) => ({ ...(prev || {}), planned: data.image_count || 0 }));
        break;
      case "images_generate":
        setImageInfo((prev) => ({ ...(prev || {}), generating: true }));
        break;
      default:
        break;
    }
  }

  function handleEvent(raw) {
    let event = "message";
    const dataLines = [];
    for (const line of raw.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) return;

    let data;
    try {
      data = JSON.parse(dataLines.join("\n"));
    } catch {
      return;
    }

    if (event === "progress") applyProgress(data);
    else if (event === "done") {
      setResult(data);
      setStatus("done");
    } else if (event === "error") {
      setStatus("error");
      setError(data.message || "Something went wrong.");
    }
  }

  async function generate() {
    if (!topic.trim() || running) return;

    reset();
    setStatus("running");
    setError("");

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(`${API_BASE}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: topic.trim() }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        throw new Error(
          `Server responded ${res.status}. Is the FastAPI backend running on port 9000?`,
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let idx;
        while ((idx = buffer.indexOf("\n\n")) !== -1) {
          const chunk = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          handleEvent(chunk);
        }
      }
    } catch (err) {
      if (err.name !== "AbortError") {
        setStatus("error");
        setError(
          err.message ||
            "Could not reach the backend. Make sure uvicorn is running on port 9000.",
        );
      }
    } finally {
      abortRef.current = null;
    }
  }

  async function copyMarkdown() {
    if (!result?.markdown) return;
    try {
      await navigator.clipboard.writeText(composeMarkdown(result.markdown, result.title));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  }

  function downloadMarkdown() {
    if (!result?.markdown) return;
    const blob = new Blob([composeMarkdown(result.markdown, result.title)], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slugify(result.title)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const routerState = mode ? "done" : running ? "active" : "pending";
  const researchState =
    needsResearch === false
      ? "done"
      : sources !== null
        ? "done"
        : needsResearch && running
          ? "active"
          : "pending";
  const planState = plan ? "done" : needsResearch === false && running ? "active" : running && (needsResearch === false || sources !== null) ? "active" : "pending";
  const sectionTotal = plan?.sectionCount || 0;
  const sectionDone = completedIds.length;
  const sectionsState =
    sectionTotal > 0 && sectionDone >= sectionTotal
      ? "done"
      : plan
        ? "active"
        : "pending";
  const imagesState = result
    ? "done"
    : imageInfo?.generating
      ? "active"
      : imageInfo
        ? "active"
        : plan && sectionDone >= sectionTotal && sectionTotal > 0
          ? "active"
          : "pending";
  const doneState = status === "done" ? "done" : "pending";

  const generatedFigures = (result?.images || []).filter(
    (img) => img.generated && img.url && !result.markdown.includes(img.filename),
  );

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#07070b] text-white">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -left-40 -top-40 h-96 w-96 rounded-full bg-sky-500/20 blur-3xl" />
        <div className="absolute -right-32 top-1/3 h-96 w-96 rounded-full bg-fuchsia-500/10 blur-3xl" />
        <div className="absolute bottom-0 left-1/3 h-80 w-80 rounded-full bg-emerald-500/10 blur-3xl" />
      </div>

      <main className="relative mx-auto w-full max-w-5xl px-5 py-10 md:py-16">
        <header className="mb-8">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 text-lg font-bold shadow-lg shadow-sky-500/20">
              B
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Blog Agent</h1>
              <p className="text-sm text-white/45">
                Research &rarr; plan &rarr; write &rarr; illustrate, automatically.
              </p>
            </div>
          </div>
        </header>

        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 shadow-2xl backdrop-blur">
          <label htmlFor="topic" className="mb-2 block text-sm font-medium text-white/70">
            Blog topic
          </label>
          <textarea
            id="topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) generate();
            }}
            rows={3}
            placeholder="e.g. Latest approaches to context engineering in LLM applications"
            className="w-full resize-none rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-sm text-white placeholder:text-white/30 outline-none transition focus:border-sky-400/60 focus:ring-2 focus:ring-sky-400/20"
          />

          <div className="mt-3 flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setTopic(s)}
                className="rounded-full border border-white/10 bg-white/[0.02] px-3 py-1 text-xs text-white/50 transition hover:border-sky-400/40 hover:text-white/80"
              >
                {s.length > 46 ? `${s.slice(0, 46)}…` : s}
              </button>
            ))}
          </div>

          <div className="mt-4 flex items-center gap-3">
            <button
              type="button"
              onClick={generate}
              disabled={running || !topic.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {running ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  Generating…
                </>
              ) : (
                <>Generate blog</>
              )}
            </button>
            {(result || status === "error") && (
              <button
                type="button"
                onClick={reset}
                className="rounded-xl border border-white/10 px-4 py-2.5 text-sm text-white/60 transition hover:bg-white/5 hover:text-white"
              >
                New post
              </button>
            )}
            <span className="ml-auto hidden text-xs text-white/30 sm:block">
              Ctrl/⌘ + Enter
            </span>
          </div>

          {status === "error" && (
            <p className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
              {error}
            </p>
          )}
        </section>

        {(running || result) && (
          <div className="mt-8 grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
            <aside className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur lg:sticky lg:top-6 lg:self-start">
              <h2 className="mb-4 text-xs font-semibold uppercase tracking-wider text-white/40">
                Pipeline
              </h2>
              <ol className="relative">
                <Step
                  label="Router"
                  state={routerState}
                  detail={
                    mode
                      ? `Mode: ${mode.replace("_", " ")}`
                      : running
                        ? "Analyzing topic…"
                        : undefined
                  }
                />
                <Step
                  label="Research"
                  state={researchState}
                  detail={
                    needsResearch === false
                      ? "Not needed (closed-book)"
                      : sources !== null
                        ? `${sources} source${sources === 1 ? "" : "s"} found`
                        : needsResearch
                          ? "Searching the web…"
                          : undefined
                  }
                />
                <Step
                  label="Plan"
                  state={planState}
                  detail={plan ? `${plan.sectionCount} sections` : "Building outline…"}
                >
                  {plan?.sections?.length ? (
                    <ul className="mt-2 space-y-1 border-l border-white/10 pl-3">
                      {plan.sections.map((s2, i) => {
                        const isDone = completedIds.includes(s2.id);
                        return (
                          <li
                            key={`${s2.id}-${i}`}
                            className="flex items-start gap-2 text-xs text-white/50"
                          >
                            <span
                              className={`mt-0.5 ${isDone ? "text-emerald-400" : "text-white/25"}`}
                            >
                              {isDone ? "✓" : "•"}
                            </span>
                            <span className={isDone ? "text-white/70" : ""}>{s2.title}</span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </Step>
                <Step
                  label="Writing sections"
                  state={sectionsState}
                  detail={
                    sectionTotal
                      ? `${Math.min(sectionDone, sectionTotal)} / ${sectionTotal} done`
                      : "Waiting…"
                  }
                />
                <Step
                  label="Images"
                  state={imagesState}
                  detail={
                    imageInfo?.generating
                      ? "Generating images…"
                      : imageInfo
                        ? `${imageInfo.planned ?? 0} planned`
                        : "Not started"
                  }
                />
                <Step label="Finalized" state={doneState} detail={result ? "Ready" : undefined} />
              </ol>
            </aside>

            <section className="min-w-0">
              {result ? (
                <article className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 shadow-2xl backdrop-blur">
                  <div className="mb-5 flex flex-wrap items-center gap-2 border-b border-white/10 pb-4">
                    <button
                      type="button"
                      onClick={downloadMarkdown}
                      className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/20"
                    >
                      ↓ Download .md
                    </button>
                    <button
                      type="button"
                      onClick={copyMarkdown}
                      className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-white/70 transition hover:bg-white/5 hover:text-white"
                    >
                      {copied ? "Copied!" : "Copy Markdown"}
                    </button>
                  </div>
                  <div className="md-body">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {composeMarkdown(result.markdown, result.title)}
                    </ReactMarkdown>
                  </div>

                  {generatedFigures.length > 0 && (
                    <div className="mt-8 border-t border-white/10 pt-6">
                      <h3 className="mb-3 text-sm font-semibold text-white/70">Figures</h3>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {generatedFigures.map((img) => (
                          <figure
                            key={img.filename}
                            className="overflow-hidden rounded-xl border border-white/10 bg-black/30"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={img.url}
                              alt={img.alt || ""}
                              className="w-full object-cover"
                            />
                            <figcaption className="px-3 py-2 text-xs text-white/50">
                              {img.caption}
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              ) : (
                <div className="grid h-full min-h-[300px] place-items-center rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-8 text-center">
                  <div>
                    <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-2 border-white/10 border-t-sky-400" />
                    <p className="text-sm text-white/50">
                      Writing your blog. Local model may take a few minutes…
                    </p>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        <footer className="mt-12 text-center text-xs text-white/25">
          LangGraph multi-agent pipeline · Next.js UI
        </footer>
      </main>
    </div>
  );
}
