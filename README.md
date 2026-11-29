# Herringbone Wang Tile Editor

A browser editor for STB herringbone Wang tilesets. Open or create an atlas PNG, edit tile artwork and connector labels, and check seams in a seeded map preview. Files load and export locally with exact pixel samples.

[Open the editor](https://lamia-zamia.github.io/herringbone-editor/)

## Documentation

- [User guide](docs/user-guide.md)
- [Atlas format](docs/format.md)
- [Extension API](docs/extension-api.md)
- [Architecture and deployment](docs/architecture.md)
- [Tests and fixtures](docs/testing.md)

## Development

Use Node 24.

```sh
npm ci
npm run dev
```

Open [the local editor](http://localhost:5173/herringbone-editor/). See [Tests and fixtures](docs/testing.md) for the full set of checks.
