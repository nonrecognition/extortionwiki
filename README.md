<div align="center">

# Extortion Wiki — Ransomware, Archived.

</div>

A living archive of ransomware extortion chats, seizure records, actor lineage, and
ransom notes. Most of this stuff disappears from the internet the moment a gang
rebrands or a server gets seized. We hoard it so you don't have to.

> Do you trust threat actors to keep their own receipts? Neither do we.

---

## What's in here

- **Negotiation transcripts** — full chat logs between ransomware crews and
  victims. Real conversations, real numbers, real tactics. Anonymized where the
  victim hasn't been publicly outed.
- **Ransom notes** — the raw `.hta`, `.html`, and `.txt` droppings ransomware
  leaves on infected machines. Decoded and searchable.
- **Seizure records** — law enforcement takedown banners, seizure notices, and
  the metadata around them. When a gang's infrastructure gets yeeted, we keep a
  copy.
- **Actor lineage** — who spawned who. Ransomware groups split, rebrand, and
  merge like a bad soap opera. We trace the family tree.
- **Documentary media** — screenshots, negotiation panels, blog posts. Visual
  evidence that the chat logs are real.

## Why

Because threat intel shouldn't live behind a vendor paywall. Most ransomware
negotiation data never surfaces — victims don't publish it, researchers guard
it, and gangs delete it when it stops being useful. The ones that do leak are
scattered across Telegram channels, Twitter threads, and academic papers.

We normalize all of it into machine-readable JSON so you can actually work
with it instead of squinting at screenshots.

## Structure

```
/
├── <Group>/                  # Negotiation transcripts per group (Akira, LockBit, …)
├── data/
│   ├── generated/            # Compiled JSON indices for notes, lineage, media
│   └── sources/              # Raw source material (ransom notes, seizure data)
├── public/
│   └── media/                # Seizure banners, documentary screenshots
├── scripts/                  # Sync, validation, and index generation
└── src/                      # Astro site source
```

## The Site

This repo powers **[extortion.wiki](https://extortion.wiki)** — a static
site that makes all of the above browsable and searchable. Built with Astro,
deployed on Cloudflare Pages.

No database. No backend. No analytics. No cookies. The search index gets
generated at build time. It works without JavaScript too.

---

## Contributing

Got chats? Got notes? Got seizure banners we're missing? Pull requests are
welcome. So are tips, leaks, and "you didn't hear this from me" style DMs.

If you prefer a quieter approach, contact us at
**[hey@pjx.wtf](mailto:hey@pjx.wtf)**.

## License

MIT — do whatever you want with the data and the code. Just don't pretend
you wrote it.

## Made by

**[nonrecognition](https://github.com/nonrecognition)**

---

> [!TIP]
> The entire site works without JavaScript. Try disabling it — search,
> navigation, transcripts, everything still renders. We're not animals.
