# Ask Agon (Home screen question box)

One question, one short answer, from a **local** model: no health data leaves
your machine. Behind the same login as the rest of the app. Read-only: the model
gets no tools and cannot change any data.

## What it uses

- **Model**: `AGON_LLM_PROVIDER=ollama`, `AGON_LLM_MODEL=<tag>` (and
  `AGON_LLM_BASE_URL`, `http://ollama:11434` inside Docker). `AGON_ASK_MODEL`
  overrides the model for Ask only. A 7-8B model fits an 8 GB GPU
  (`qwen2.5:7b` is the default in `.env.example`).
- **Your data**: the curated read-only queries of the MCP layer (plan, wellness,
  training summary, latest runs, data freshness).
- **Sports-science notes** (optional): pages under `wiki/` of the vault at
  `AGON_VAULT_PATH`. Answers paraphrase them and cite the page name.

## Enable the vault inside Docker

The app container cannot see host paths. Add this to your **own**
`docker-compose.override.yml` (untracked) and rebuild/restart the app:

```yaml
services:
  app:
    volumes:
      - /absolute/path/to/your/vault:/vault:ro
    environment:
      AGON_VAULT_PATH: /vault
```

The vault is private and copyrighted: never put it in the repo.

## Limits

- Ollama's default context window is 4096 tokens, so the context sent to the
  model is capped at 7000 characters (`lib/ask.ts`). Raise `num_ctx` before
  raising the cap.
- The first question after the model was idle loads it into GPU memory and can
  take up to a minute; later answers take a few seconds.
- Answers are only as good as the data: when the newest sleep entry is old, the
  answer says so.
