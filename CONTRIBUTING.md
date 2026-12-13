# Contributing to GreenGuard (Plant World)

Thank you for contributing! To keep the repository clean and collaborative:

## Branching & Pull Requests

1. Create a feature branch from `main` instead of committing directly to `main`:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. Keep commits focused with clear, descriptive messages (for example, `feat: add disease detection UI` or `fix: handle empty commonNames`).
3. Open a Pull Request against `main` so CI checks run automatically.

## Code Style & Testing

- **Python**: Follow Ruff formatting/lint rules in `pyproject.toml`. Run `ruff check backend tests` and `pytest` before pushing.
- **JavaScript / CSS / HTML**: Follow the rules in `.eslintrc.json` and `.prettierrc`.
- **Secrets**: Never commit `.env` files, API keys, or credentials. Document new environment variables in `.env.example`.
