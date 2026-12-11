from __future__ import annotations

import json
import os
from datetime import date
from pathlib import Path
from typing import Any, Iterator

BASE_DIR = Path(__file__).resolve().parent
os.chdir(BASE_DIR)

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend import app as graph

IMAGES_DIR = BASE_DIR / "images"
IMAGES_DIR.mkdir(exist_ok=True)

app = FastAPI(title="Blog Agent API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_origin_regex=r"^http://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/images", StaticFiles(directory=str(IMAGES_DIR)), name="images")


class GenerateRequest(BaseModel):
    topic: str


def _jsonable(value: Any) -> Any:
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if hasattr(value, "model_dump"):
        return value.model_dump()
    if isinstance(value, dict):
        return {k: _jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(v) for v in value]
    return str(value)


def _sse(event: str, data: Any) -> str:
    payload = json.dumps(_jsonable(data), ensure_ascii=False)
    return f"event: {event}\ndata: {payload}\n\n"


def _extract_update(item: Any) -> tuple[tuple, dict]:
    if (
        isinstance(item, tuple)
        and len(item) == 2
        and isinstance(item[0], tuple)
        and isinstance(item[1], dict)
    ):
        return item[0], item[1]
    if isinstance(item, dict):
        return (), item
    return (), {}


def _stream_generate(topic: str) -> Iterator[str]:
    inputs = {
        "topic": topic,
        "as_of": date.today().isoformat(),
        "sections": [],
    }

    final_md: str | None = None
    blog_title: str | None = None
    images: list[dict] = []

    try:
        for item in graph.stream(inputs, stream_mode="updates", subgraphs=True):
            namespace, update = _extract_update(item)

            for node_name, node_out in update.items():
                if not isinstance(node_out, dict):
                    continue

                if node_name == "router":
                    yield _sse(
                        "progress",
                        {
                            "stage": "router",
                            "label": "Analyzing topic",
                            "mode": node_out.get("mode"),
                            "needs_research": node_out.get("needs_research"),
                        },
                    )
                elif node_name == "research":
                    evidence = node_out.get("evidence") or []
                    yield _sse(
                        "progress",
                        {
                            "stage": "research",
                            "label": "Researching",
                            "sources": len(evidence),
                        },
                    )
                elif node_name == "orchestrator":
                    plan = node_out.get("plan")
                    plan_data = _jsonable(plan)
                    tasks = (plan_data or {}).get("tasks") or []
                    if isinstance(plan_data, dict):
                        blog_title = plan_data.get("blog_title") or blog_title
                    yield _sse(
                        "progress",
                        {
                            "stage": "orchestrator",
                            "label": "Planning sections",
                            "title": blog_title,
                            "section_count": len(tasks),
                            "sections": [
                                {"id": t.get("id"), "title": t.get("title")}
                                for t in tasks
                            ],
                        },
                    )
                elif node_name == "worker":
                    sections = node_out.get("sections") or []
                    ids = [s[0] for s in sections if isinstance(s, (list, tuple)) and s]
                    yield _sse(
                        "progress",
                        {
                            "stage": "worker",
                            "label": "Writing section",
                            "completed_ids": ids,
                        },
                    )
                elif node_name == "merge_content":
                    yield _sse(
                        "progress",
                        {"stage": "merge", "label": "Merging content"},
                    )
                elif node_name == "decide_images":
                    specs = node_out.get("image_specs") or []
                    images = specs
                    yield _sse(
                        "progress",
                        {
                            "stage": "images_plan",
                            "label": "Planning images",
                            "image_count": len(specs),
                        },
                    )
                elif node_name == "generate_and_place_images":
                    if node_out.get("final"):
                        final_md = node_out["final"]
                    yield _sse(
                        "progress",
                        {
                            "stage": "images_generate",
                            "label": "Generating images",
                        },
                    )

                if node_out.get("final"):
                    final_md = node_out["final"]

        if final_md is None:
            yield _sse("error", {"message": "Generation finished without final content."})
            return

        enriched_images = []
        for spec in images or []:
            filename = spec.get("filename")
            exists = bool(filename) and (IMAGES_DIR / filename).is_file()
            enriched_images.append(
                {
                    **spec,
                    "generated": exists,
                    "url": f"/images/{filename}" if exists else None,
                }
            )

        yield _sse(
            "done",
            {
                "title": blog_title or "Blog",
                "markdown": final_md,
                "images": enriched_images,
            },
        )
    except Exception as exc:  # noqa: BLE001
        yield _sse("error", {"message": str(exc)})


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/api/generate")
def generate(req: GenerateRequest) -> StreamingResponse:
    topic = (req.topic or "").strip()
    if not topic:
        raise HTTPException(status_code=400, detail="Topic is required.")
    return StreamingResponse(
        _stream_generate(topic),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/blogs")
def list_blogs() -> dict:
    posts = []
    for path in sorted(BASE_DIR.glob("*.md"), key=lambda p: p.stat().st_mtime, reverse=True):
        title = path.stem.replace("_", " ")
        try:
            first_line = path.read_text(encoding="utf-8").splitlines()[0]
            if first_line.startswith("#"):
                title = first_line.lstrip("#").strip()
        except Exception:
            pass
        posts.append(
            {
                "filename": path.name,
                "title": title,
                "modified": int(path.stat().st_mtime),
            }
        )
    return {"blogs": posts}


@app.get("/api/blogs/{filename}")
def get_blog(filename: str) -> dict:
    name = Path(filename).name
    path = BASE_DIR / name
    if not path.exists() or path.suffix != ".md":
        raise HTTPException(status_code=404, detail="Blog not found.")
    return {"filename": name, "markdown": path.read_text(encoding="utf-8")}
