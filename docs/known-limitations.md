# Known limitations

- **Safety:** launched code runs in Docker and is not inspected. No accounts;
  use only on your own computer.
- **Projects:** one service, one port, a health check. Suggestions cover npm,
  Flask, FastAPI and HTML, in the main folder.
- **Data:** removing an instance deletes its data. There is no backup.
- **Monitoring:** Nucleus does not recheck running apps by itself.
- **Evidence:** one owner, three imported projects, no outside user, no timing
  comparison. Windows runs are reported by the owner, not recorded. Unit tests use a fake Docker.
- **Process:** no GitHub review comments, no board, `main` is not protected.

Remove a line only with evidence that it is no longer true.
