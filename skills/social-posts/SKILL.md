---
name: social-posts
description: "Preview requested social posts with show_html using platform-style cards and carousels. Use for drafting or previewing social content; this skill does not publish posts."
---

# Social post previews

When `show_html` is available and the person asks for social content, show a preview and carry on with the work.
Use the person's language for the copy and preview labels. Skip this for a blog post or an article.
This is a local preview. Publishing requires a separately available tool or a user-authorized browser workflow;
check the target platform's current official rules before publishing, and report only actions actually completed.

## Fill the template

`posts.html` sits next to this guide, in the folder named by this skill's `root`. Copy it to your working folder and replace
only the JSON in the `posts-data` block at the top. Keep the rest, including the licence notice at the top of the file.

```json
{
  "account": { "name": "Juniper Coffee", "handle": "junipercoffee", "subtitle": "Roasters in Leeds", "avatar": "avatar.png" },
  "posts": [{
    "title": "Autumn launch",
    "when": "Draft",
    "text": "Text for every platform that has none of its own.",
    "media": [{ "src": "photo.jpg", "alt": "A bag of coffee" }],
    "platforms": {
      "instagram": { "text": "Its own caption.", "media": [] },
      "x": {}
    }
  }]
}
```

- `platforms` decides which previews show: `instagram`, `linkedin`, `x`, `threads`, `facebook`, `tiktok`, `reels`, `shorts`. Each can
  have its own `text`, `media` and `when`; anything left out comes from the post. Write each platform's text for that platform.
- A plan of several posts is several entries in `posts`; they stack on one page.
- With no `avatar` the card shows initials. No media and empty text still draw properly.
- `media` items: an image `{ "src", "alt" }`, a video `{ "video", "poster", "duration" }` (seconds), or a slide (below). Add `width` and
  `height` when a file's size can't be read, so its shape can be checked.

## Show it

Pick by what the post has:

| The post has | Do this |
|---|---|
| Only text, or slides you wrote | Send the file's whole text as `html`. At most 256 KB, and the template is about 48 KB. |
| Images on disk | Make a folder: the template as `index.html`, the images beside it, named in `src` (`"src": "photo.jpg"`). Show it with `path`. png, jpg, gif, webp, avif and svg work. The folder holds at most 5 MB and 200 files, and `index.html` at most 256 KB, so shrink big images first. |
| An image on the web | Download it into the folder first. The chat blocks images from other sites, and the card says so. |
| A video on disk | Put it in the folder and name it: `{ "video": "clip.mp4", "poster": "frame.jpg" }`. It plays and seeks in the chat, at any size: mp4 (H.264), webm or mov. It plays from the folder and isn't copied, so keep the file there unchanged. If it is moved, edited or deleted, the card falls back to the poster until you show the page again. Always add a poster. |

Call `show_html` with `title` and the `path`, or the `html`. To change a preview, call it again with the page's `app_id`.
The person can save the local preview and its media files.

## Carousels without images

You can make a carousel with no image tool: write the slides. `layout` slides take care of the design, and set the shape with
`"slideShape": "4:5"` (the default) or `"1:1"` on the post.

```json
"brand": { "background": "#2b1d16", "text": "#fbf3e6", "accent": "#e8a15b" },
"media": [
  { "layout": "cover", "kicker": "New on Friday", "title": "Three things to know", "note": "Swipe to read" },
  { "layout": "points", "title": "What's in the bag", "points": ["Plum", "Cocoa", "Smoke"] },
  { "layout": "quote", "quote": "Like the first cold morning.", "by": "Priya, head roaster" },
  { "html": "<p class=\"slide-kicker\">Your own</p><h3 class=\"slide-title\">Any HTML you like</h3>" }
]
```

Write a good carousel like this: one idea per slide, a cover that promises something specific, 5 to 10 slides, about 20 words a
slide, and a last slide that says what to do next. In your own `html` slides size text in `cqw` (a percentage of the slide's width),
so it fits at every size.

These slides show in the preview only. To post them for real, the person needs them as images, or as a PDF for LinkedIn: say so
plainly. This skill can't export them.

## Preview boundaries

The template shows content counts and an approximate platform layout. It does not validate current caption,
hashtag, media-count, duration or upload limits. Use current official documentation or the connected publishing
tool's validated schema when an actual publishing task needs those limits.

Keep the existing platform layouts for supported cards. For a platform without a dedicated layout, such as
Xiaohongshu or Weibo, use the closest generic card and label it as an approximation. Do not claim an exact
platform preview or a successful publication merely because a card was rendered.
