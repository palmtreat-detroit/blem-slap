# Embedding BlemInk Slap in the Shopify theme

The demo is a static site: `index.html`, `main.js`, `femhead.js`, and the folders `models/`, `brand/` and `patches/`.
Three.js loads from jsDelivr. Every path in the code is **relative**, so the whole folder runs from any subfolder or host.
Nothing has to be built.

## 1. Host the files

The models are binary files (`.fbz` = gzipped FBX, plus `.webp` textures). The game loads only these:

| folder | files the game loads | size |
|---|---|---|
| `models/m012/` | `head.fbz`, `head_color.webp`, `head_normal.webp`, `body_color.webp` | ~2 MB |
| `models/f004/` | `head.fbz`, `head_color.webp`, `head_normal.webp`, `opacity.webp`, `body_color.webp` | ~3.2 MB |
| `brand/`, `patches/` | logos and patch PNGs | ~3.4 MB |

The repo holds only these files, so you can upload the whole folder as it is (the root `*-backup.js` files are git-ignored and never pushed).

**Option A (recommended): an external static host, embedded in an iframe.**
Examples: GitHub Pages (already set up: `palmtreat-detroit/blem-slap`, `gh-pages`), Netlify or Cloudflare Pages.
This is the most robust choice. The theme's CSS and JS can't interfere with the game, and the game can't slow down the theme.
You can update it without touching the theme.

**Option B: Shopify's own CDN.** Shopify's theme `assets/` folder is flat (no subfolders), and the code expects folders.
So upload the files under *Content → Files* instead and host `index.html` through Option A. Alternatively, use an app
or proxy that serves a real folder. If you ever flatten the files into `assets/`, the paths in `main.js` (`models/m012/`,
`models/f004/`, `patches/`, `brand/`) and `femhead.js` must be changed to `{{ 'file' | asset_url }}` URLs. That isn't worth it for this demo.

## 2. Add it to a page: a section with an iframe

Create `sections/blem-slap.liquid` in the theme (*Online Store → Themes → Edit code → Sections → Add a new section*):

```liquid
<div class="blem-slap" style="position:relative;width:100%;aspect-ratio:{{ section.settings.ratio }};max-height:90vh;">
  <iframe
    src="{{ section.settings.url }}?couponCode={{ section.settings.code | url_encode }}&couponText={{ section.settings.text | url_encode }}&shopUrl={{ shop.url | url_encode }}&boothUrl={{ section.settings.booth | url_encode }}"
    title="BlemInk Slap"
    loading="lazy"
    allow="clipboard-write; autoplay"
    style="position:absolute;inset:0;width:100%;height:100%;border:0;border-radius:16px;"></iframe>
</div>
<script>
  // analytics: the game posts its events to this page
  addEventListener('message', (e) => {
    if (!e.data || !/^blem:/.test(e.data.type)) return;
    if (e.data.type === 'blem:win')    window.dataLayer?.push({ event: 'blem_win', wins: e.data.wins });
    if (e.data.type === 'blem:coupon') window.dataLayer?.push({ event: 'blem_coupon', code: e.data.code });
    // or Shopify.analytics.publish('blem_coupon', e.data) for a Customer Events custom pixel
  });
</script>
{% schema %}
{
  "name": "BlemInk Slap",
  "settings": [
    { "type": "url",  "id": "url",   "label": "Game URL", "default": "https://palmtreat-detroit.github.io/blem-slap/" },
    { "type": "text", "id": "code",  "label": "Discount code", "default": "SLAP10" },
    { "type": "text", "id": "text",  "label": "Discount label", "default": "10% OFF" },
    { "type": "url",  "id": "booth", "label": "AR Patch Booth page (optional)" },
    { "type": "select", "id": "ratio", "label": "Shape", "default": "4/3",
      "options": [ { "value": "4/3", "label": "Landscape" }, { "value": "3/4", "label": "Portrait (mobile-first)" }, { "value": "1/1", "label": "Square" } ] }
  ],
  "presets": [ { "name": "BlemInk Slap" } ]
}
{% endschema %}
```

Then add the **BlemInk Slap** section to any page in the theme editor. On phones, use the portrait shape (or the `max-height`) so the
patch rails and the face both fit. The game lays itself out for narrow screens by itself.

*App-block alternative:* if the store gets a custom app later, the same iframe and `<script>` can go in a theme app extension
block. Nothing in the game changes.

## 3. The discount code

1. In Shopify admin, go to *Discounts → Create discount → Amount off products/order*. Create the code you'll show,
   e.g. `SLAP10` at 10% off, limited to one use per customer. **The placeholder `SLAP10` does nothing until this code exists.**
2. Put the same code in the section setting (or in `window.BLEM_CONFIG`, below).

The coupon appears after `winsForCoupon` completed games (default 1; it counts in the visitor's browser).
Its **SHOP PATCHES** button links to `shopUrl/discount/CODE?redirect=/collections/all`. Shopify's `/discount/CODE` link applies the code
to the cart automatically, then redirects. It opens with `target="_top"`, so it leaves the iframe and opens on the storefront.

## 4. Configuration

All keys are optional:

| key | default | |
|---|---|---|
| `couponCode` | `SLAP10` | must exist in Shopify Discounts |
| `couponText` | `10% OFF` | big text on the coupon card |
| `winsForCoupon` | `1` | completed games before the coupon shows |
| `boothUrl` | *(empty)* | link to the AR Patch Booth; when set, the coupon card plugs it |
| `boothText` | `20% OFF` | the booth's bigger discount, shown in that plug |
| `shopUrl` | `https://blemink.com` | base for the `/discount/CODE` link |
| `redirect` | `/collections/all` | where the discount link lands |
| `fine` | `One use per customer. Exclusions may apply.` | small print |

* **Iframe embed:** pass them as URL parameters, e.g. `index.html?couponCode=SLAP10&winsForCoupon=1`.
* **Same-page embed** (the files served from your own domain and included directly): set them before the game script runs:
  ```html
  <script>window.BLEM_CONFIG = { couponCode: 'SLAP10', couponText: '10% OFF', shopUrl: 'https://blemink.com' };</script>
  ```

## 5. Analytics events

| event | detail | when |
|---|---|---|
| `blem:win` | `{ wins }` | each completed game (all zits popped / all patches placed) |
| `blem:coupon` | `{ code }` | the coupon card is shown |
| `blem:progress` | `{ f, label }` | load progress, 0–1 (used by the loader) |

They fire as `CustomEvent`s on the game's `window` (`addEventListener('blem:win', e => e.detail.wins)`). Inside an iframe, `blem:win`
and `blem:coupon` are also sent to the parent page with `postMessage({ type, ...detail })`, which the section script above listens for.

## 6. Performance notes

- First paint loads only the male head (~2 MB). Her rig loads in idle time after he's on screen.
- If you host on Shopify Files or another CDN, keep the `.fbz` files as they are (already gzipped). The loader also accepts a
  server that decodes them on the fly.
- The **Game URL** must be `https` and must allow framing. GitHub Pages, Netlify and Cloudflare Pages allow it by default.
- When you edit a texture, bump `TEXV` in `femhead.js` (and the matching `?t=` in the `index.html` preload) so returning visitors get the new file.
