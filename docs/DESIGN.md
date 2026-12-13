# MELO — Discord visual system

How the MELO reference design (violet glass music dashboard) is realised inside
Discord. Nothing here is a screenshot of an app: every surface is a Discord
message built from **Components V2** (containers, sections, text displays,
separators, media galleries, buttons, selects, modals).

Source of truth for the tokens: `apps/bot/src/player/design.ts`.
Surfaces: `premium-panels.ts` (interactive panels) and `premium-commands.ts`
(one-shot replies).

---

## 1. Why Components V2

Classic embeds cap out at a coloured strip, a thumbnail and three field columns,
which cannot reproduce the reference's card layout. Components V2 gives us:

| Reference element | Discord primitive |
| --- | --- |
| violet glass card | `ContainerBuilder` + `setAccentColor()` (the left rail) |
| artwork + text column | `SectionBuilder` + `setThumbnailAccessory()` |
| large album art | `MediaGalleryBuilder` (edge-to-edge image) |
| card dividers | `SeparatorBuilder` (`divider` true/false, spacing) |
| typography hierarchy | markdown inside `TextDisplayBuilder` |
| control cluster | `ActionRowBuilder<ButtonBuilder>` |

Payloads are sent with `MessageFlags.IsComponentsV2` (`v2Payload()`), and when a
message is V2 it **cannot** carry embeds or content — the whole surface must live
in components. That is by design here: one rendering path, no mixed messages.

`discord.js 14.28` ships the full builder set (`Container`, `Section`,
`TextDisplay`, `Separator`, `Thumbnail`, `MediaGallery`, `File`), so the design
does not need hand-written JSON.

## 2. Tokens

```ts
SURFACE_ACCENT = {
  player:    0x8b5cf6,  // brand violet — the primary card
  queue:     0x7c3aed,  // deeper violet for lists
  studio:    0xa78bfa,  // lavender for audio tools
  library:   0x8b5cf6,  // playlists / search
  lyrics:    0xd8b4fe,  // soft highlight
  discovery: 0x38bdf8,  // cool blue for recommendations
  stats:     0x34d399,  // mint for numbers
  neutral:   0x1b1b2a   // idle / settings
}
```

The reference's palette is preserved as Discord integers (embeds and containers
both take 24-bit colour). Neon glow cannot be replicated by Discord, so
hierarchy is carried by **weight, spacing and the accent rail** instead of shadow.

## 3. Typography

Discord renders one font (gg sans). The reference's weight ladder is mapped to
markdown that Discord actually supports:

| Reference | Discord |
| --- | --- |
| eyebrow / small-caps label | `-# LABEL` (subtext, smaller + muted) — `eyebrow()` |
| page title | `##` / `###` heading |
| track title | `###` heading inside a section |
| artist subtitle | `-#` or bold body |
| tabular numerals (`01:45`) | inline code `` `1:45` `` — `metric()` |
| divider rail | `━ ● ─` drawn with box-drawing glyphs — `progressRail()` |

Rules kept from the brief: no exotic Unicode that breaks screen readers, no
fake "custom fonts", and code spans only around numerals so copy stays legible.

## 4. Surfaces

### Player (`premiumPlayer`)
Hero artwork + section (eyebrow → title → artist) → divider → album / requester /
source → dot rail with mono timecodes → session footer (channel, listeners,
volume meter, active chips). Buttons: transport row (shuffle, previous,
play/pause, skip, stop), secondary row (loop, −10, +10, autoplay, studio),
utility row (lyrics, queue, save, share).

### Queue (`premiumQueue`)
Header with count and total duration, now-playing strip, numbered rows
(`01` + title + `artist · 1:45 · requester`), footer with loop/autoplay/DJ state,
then a select menu (inspect a track) and paging / shuffle / clear rows.
Selecting a row opens a focused music card with play-now, up, down, remove.

### Audio Studio (`premiumStudio`)
Real signal chain (preset, peak dB, preamp), then only the effects that are
actually engaged — never a catalogue of things that do not work. Buttons map
1:1 to engine effects: bass, treble, nightcore, vaporwave, karaoke, 8D, tremolo,
vibrato, lo-fi, plus reset / presets / save.

### Equalizer (`premiumEqualizer`)
A bipolar meter rack: +12 dB at the top, 0 dB in the middle, −12 dB at the
bottom. Boosted bands fill `█` upward, cut bands fill `▒` downward, so the curve
is readable. Below it, the real dB values per band and a summary line
("3 boosted · 2 cut · 10 flat · strongest band 63 Hz (+5.0 dB)").
Preset buttons apply real `FILTER_PRESETS` entries; `Edit band` opens a select
that opens a gain modal (−12…+12 dB).

### Presets
`/studio presets` renders every real preset with its description and a button
that applies it. `Saved presets` lists the user's own rows from `eq_presets`
with Load / Delete wired to the repository.

### Playlists (`premiumPlaylists` / `premiumPlaylistDetail`)
Gallery rows with cover tile, name, visibility, track count, total duration and
relative update time. Detail view: hero cover, description, count + total
duration, numbered tracklist with artist and mono durations, Play / Shuffle /
All playlists.

### Search (`/search`)
Numbered result list with artist, duration and source, plus pick buttons that
carry the query in the custom id and re-resolve the same slot — no hidden cache,
and the queued track is real.

### Discovery / moods
Recommendation list where **every row states why it was chosen**; mood grid as a
two-column tile layout with emoji, label and blurb.

### Stats / profile / history / help / about / settings / premium / developer
Same card grammar: mono numerals for every figure, `-#` captions, no invented
numbers. Latency that has not been measured renders as `unmeasured`, never `0 ms`.

## 5. Motion

Discord has no CSS transitions. The reference's animations are re-created as
**real state transitions**:

* The now-playing card is a single persisted message edited in place
  (`NowPlayingController`, table `controller_messages`).
* Edits are throttled (4 s per guild) and coalesced, and are skipped entirely
  when a render signature shows nothing changed.
* The progress rail advances because `positionMs` advances; the card changes
  when the track, pause state, volume, preset or listener count changes.
* No spinners, no fake waveform, no decorative pulse.

## 6. Boundaries

* Processing is **server-stream wide**. The studio copy says "everyone hears it";
  MELO never claims per-listener audio.
* Only implemented effects are exposed. The studio reads its list from
  `AudioEffectState`, so adding a button without engine support is impossible
  without a type change.
* Premium is honest: the card states that no purchase can happen from Discord.
* Artwork URLs are normalised by `artworkUrl()` — relative paths are resolved
  against `PUBLIC_URL`, otherwise a CDN fallback is used, so art never breaks.

## 7. Testing

`tests/unit/premium-design.test.ts` (29 tests) asserts:

* every payload carries the V2 flag and never embeds;
* the player shows artwork, artist, album, requester, source, mono timecodes and
  a percentage derived from the real position;
* the progress rail fill grows with position;
* state chips appear only for state that is on;
* empty states never show fake track data;
* **every rendered button id is handled** (`assertWired`) — no dead controls;
* queue paging, clamping and totals;
* the equalizer's cut bands never paint a boost row, and every preset button
  maps to a real preset id;
* lyrics highlight the active line and dim the past;
* latency renders as `unmeasured` when unknown.

Run: `npx vitest run`.
