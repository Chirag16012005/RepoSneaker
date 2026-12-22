# Background Workers (`services/workers`)

Planned for a later phase.

This service will run asynchronous BullMQ workers for:

- Repository cloning and checkout at a pinned commit SHA.
- Incremental C++ indexing and chunk extraction.
- Embedding generation and index persistence.
- Change-impact job execution.

Deferred until the ingestion pipeline phase.
