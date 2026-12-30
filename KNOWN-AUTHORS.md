# Known AI authors list

`known-authors.json` names authors whose books noBookSlop marks **Known AI Author**. The list is empty so far. The extension ships with a copy. A build with a repository address also downloads this file from the `main` branch once a day and uses the newer of the two; nothing about the user is sent.

## Format

```json
{
  "version": 1,
  "updated": "YYYY-MM-DD",
  "authors": [
    {
      "name": "Author Name",
      "aliases": ["Other spelling"],
      "marketplaces": ["amazon.in"],
      "evidence": "One line, shown to users in the banner and evidence panel.",
      "added": "YYYY-MM-DD"
    }
  ]
}
```

- `name` is matched against the book's author as Amazon shows it, ignoring case, accents and punctuation.
- `aliases` (optional, up to 10): other names the same author publishes under.
- `marketplaces` (optional): limit the entry to these Amazon sites. Leave it out for all sites.
- `evidence` (up to 300 characters): what the listing rests on. Users see it.
- Malformed entries are skipped; a file over 2 MB or 20,000 authors is ignored as a whole.

## When an author is listed

An entry needs a public issue with evidence that anyone can check, and at least one of:

1. Two or more of the author's books settled as AI Slop by their own readers (three or more low-star reviews saying the text is AI-written).
2. The author or publisher states that the books are AI-generated.
3. A catalogue that cannot be written by hand: for example ten or more full-length books within 90 days, together with reader reports of AI text on at least one of them.

Pace alone, cover art alone, or one reader's review is not enough.

## Safeguards in the extension

- A book dated before ChatGPT's release (30 Nov 2022) or from a traditional imprint is scored normally, because the entry is then probably a different person with the same name. The book's own page is read for this before anything is shown.
- "Not AI, trust this author" overrides the list for that user.
- Users can turn the list off in Options.

## Disputes

Open an issue titled `Known AI authors list: <name>`. An entry under dispute is removed while it is reviewed if its evidence does not meet the rules above.
