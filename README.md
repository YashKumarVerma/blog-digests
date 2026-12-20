# blog-digests

Hugo site, same setup as [yashkumarverma.github.io](https://github.com/YashKumarVerma/yashkumarverma.github.io). Theme `themes/coloroid` is adapted from [go-backend.how](https://github.com/pratikgajjar/go-backend.how) (GPL-3.0, see `LICENSE`).

```sh
brew install hugo
hugo server -D                          # http://localhost:1313/blog-digests/
hugo new content posts/<slug>/index.md  # new post; set `theme` from data/themes.yaml
```

Pushing `master` deploys to GitHub Pages via `.github/workflows/hugo.yml`.
