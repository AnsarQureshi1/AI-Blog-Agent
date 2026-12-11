# Blog Agent

An AI-powered blog writing application that turns a single topic into a complete, well-structured blog post. It plans the content, optionally researches the web for up-to-date information, writes sections in parallel, and adds relevant diagrams/images to the final article.

## Features

- **Topic-to-blog generation** — enter a topic and receive a full Markdown blog post.
- **Smart routing** — classifies each topic as evergreen, hybrid, or news-oriented to decide when web research is needed.
- **Web research (optional)** — pulls supporting sources via Tavily for time-sensitive or evidence-based topics.
- **Structured planning** — generates a clear blog plan (title, audience, tone, and section outline) before writing.
- **Parallel section writing** — drafts multiple sections concurrently for faster generation.
- **Automatic visuals** — plans and generates relevant diagrams/images and places them in the article.
- **Live progress UI** — tracks each pipeline stage in real time (routing, research, planning, writing, images).
- **Export-ready output** — preview, copy, or download the generated Markdown; posts are saved locally.

## How It Works

The project is built as a LangGraph pipeline:

1. **Router** — analyzes the topic and decides the writing mode (`closed_book`, `hybrid`, or `open_book`).
2. **Research** — (when needed) collects and normalizes web evidence.
3. **Orchestrator** — creates a structured blog plan and section tasks.
4. **Workers** — write each section in parallel using the plan and evidence.
5. **Reducer** — merges sections, plans visuals, generates/places images, and writes the final `.md` file.

## Tech Stack

- **Backend:** Python, FastAPI, LangGraph, LangChain, Pydantic
- **LLM (local):** Ollama (`qwen2.5:7b-instruct-q5_K_M`)
- **Research:** Tavily Search API (optional)
- **Image generation:** Google Gemini image model (optional)
- **Frontend:** Next.js (App Router), React, Tailwind CSS, React Markdown

## Project Structure

```text
blog-Agent/
├── api.py               # FastAPI server (SSE streaming API)
├── backend.py           # LangGraph blog generation pipeline
├── requirements.txt     # Python dependencies
├── README.md
├── .env.example         # Environment variable template
├── images/              # Generated images
├── ui/                  # Next.js frontend
│   ├── app/
│   └── package.json
├── 01.ipynb             # Development notebook
└── 02.ipynb             # Development notebook
```

## Prerequisites

- Python 3.10+ (project tested with a local virtual environment)
- Node.js 18+ and npm
- [Ollama](https://ollama.com/) installed and running
- The local model pulled in Ollama:

```bash
ollama pull qwen2.5:7b-instruct-q5_K_M
```

## Setup

### 1. Clone the repository

```bash
git clone <your-repo-url>
cd <your-repo-folder>
```

### 2. Backend setup

Create/activate a virtual environment and install dependencies:

```bash
cd blog-Agent
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

### 3. Frontend setup

```bash
cd blog-Agent/ui
npm install
```

### 4. Environment variables

Create a `.env` file inside `blog-Agent/` (you can copy `.env.example`):

```bash
cd blog-Agent
cp .env.example .env
```

Update the values:

```env
# Required for real image generation
GOOGLE_API_KEY=your_google_api_key

# Optional: enables web research for up-to-date topics
TAVILY_API_KEY=your_tavily_api_key
```

- Without `TAVILY_API_KEY`, research returns no sources (the app still generates content).
- Without `GOOGLE_API_KEY`, image generation will fall back to a placeholder/error block in the output.

## Running the App

Start the backend and frontend in separate terminals.

### Terminal 1 — Backend (FastAPI)

```bash
cd blog-Agent
source venv/bin/activate  # Windows: venv\Scripts\activate
uvicorn api:app --reload --port 9000
```

### Terminal 2 — Frontend (Next.js)

```bash
cd blog-Agent/ui
npm run dev
```

Open the UI at: [http://localhost:3000](http://localhost:3000) (or the port shown in the terminal).

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/generate` | Generate a blog post (SSE stream with live progress) |
| `GET` | `/api/blogs` | List generated blog posts |
| `GET` | `/api/blogs/{filename}` | Fetch a generated blog post |
| `GET` | `/api/health` | Health check |
| `GET` | `/images/{filename}` | Serve generated images |

### Example request

```bash
curl -X POST http://localhost:9000/api/generate \
  -H "Content-Type: application/json" \
  -d '{"topic": "What is self-attention in transformers?"}'
```

## Configuration Notes

- The frontend reads the backend URL from `NEXT_PUBLIC_API_BASE` (defaults to `http://localhost:9000`).
- The backend uses a local Ollama model configured in `backend.py`.
- Generated Markdown files are saved in the `blog-Agent/` directory, and images are saved in `blog-Agent/images/`.

## Limitations

- Generation speed depends on local model performance and can take a few minutes.
- Output quality depends on the selected local model and available context.
- Web research and image generation require external API keys.

## License

This project is provided for educational and portfolio use. Add a license file if you plan to distribute it publicly.
