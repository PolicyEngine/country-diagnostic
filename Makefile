.PHONY: install dev build test lint data data-check test-python

# Install dependencies
install:
	bun install --frozen-lockfile

# Run the dashboard locally (http://localhost:3000/uk/economy)
dev:
	bun run dev

# Production build
build:
	bun run build

# Unit and component tests
test:
	bun run test

# ESLint
lint:
	bun run lint

# Fetch every source and rebuild public/data (then the household calculations)
data:
	uv sync --locked --extra households
	uv run country-diagnostic-data build
	uv run country-diagnostic-data households

# The CI data checks: schema, sanity bounds, stale data
data-check:
	uv run country-diagnostic-data validate

# Python tests (pipeline/tests) with ruff
test-python:
	uv run ruff check pipeline
	uv run ruff format --check pipeline
	uv run pytest
