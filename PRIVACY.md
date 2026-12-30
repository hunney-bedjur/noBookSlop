# noBookSlop privacy policy

Last updated: 29 December 2026

noBookSlop is a browser extension, published by hunney_bedjur, that checks books on amazon.in for signs of AI generation and marks the ones that look doubtful. This policy covers the extension only.

The short version: every check runs inside your browser. I have no server, so I receive nothing about you, the books you look at or your Amazon account, unless you choose to send me a report.

## Before you turn it on

The extension does nothing when it is first installed. It opens a page that explains what it reads, and it starts only after you choose one of two options there: keep it on, so that books are checked as you browse, or check a page only when you ask. You can switch between the two, or turn it off, at any time from the toolbar button.

## What it reads

On amazon.in search results, book pages, author stores, category pages and bestseller lists, and in the review lists it requests, it reads:

- book details: title, author, format, publisher, publication date, description, rating and number of ratings
- Amazon's summary of the reviews, and the reviews themselves: stars, title, text, date and helpful votes
- the greeting in the account menu, to see whether you are signed in. The greeting contains your first name. The name is not saved.

It does not run on your cart, checkout, payment, order or account pages, in private (Incognito) windows, or on any other website. It does not read your passwords or cookies.

## Pages it opens in the background

To check a book in a list, noBookSlop requests that book's page from Amazon. If you are signed in, it also requests the book's 1-star reviews, and sometimes its 2-star reviews. That is up to three requests per book, for the books on your screen and the next few, and never more than 450 in any hour. On a book's own page it requests only the reviews.

Your browser sends these requests with your Amazon session, as it does when you open a page yourself. Amazon therefore receives them from your account, for books you may never have clicked on, and may treat them as pages you viewed. Amazon's own privacy notice covers what it does with them. You can turn off the review requests in Options, or turn off the extension to stop all of them.

## What it keeps on your device

All of this stays in your browser's extension storage:

| What | How long |
|---|---|
| Results: the book's title, author, format, publisher, publication date and Amazon ID, the verdict and the reasons for it, and whether you were signed in | 14 days, or 60 days for flagged books. Up to 5,000 books |
| Authors seen in your results, with the titles and release dates of their books and any of their books flagged by readers | 90 days after you last saw one of their books. Up to 2,000 authors |
| Your settings, your trusted and blocked lists, and the date you turned noBookSlop on | Until you change them or remove the extension |
| The times of recent requests to Amazon, used to limit the pace | One hour, cleared as you browse |

This is a partial record of the books you have looked at on amazon.in. It is used only to avoid asking Amazon again and to compare an author's books. Expired entries are deleted while you use noBookSlop.

**Options > Clear saved results** deletes the first two at once. Removing the extension deletes everything.

## What leaves your browser

Apart from the requests to Amazon described above, three things can:

- **The known authors list.** noBookSlop can use a public list of authors kept on GitHub. If your version has a download address (Options > Known AI authors says so), it fetches the list once a day and keeps a copy on your device. GitHub receives your IP address, as with any download. The request contains nothing about you or your books. Turning the list off in Options stops the download.
- **Reports of a wrong flag.** "Report a wrong flag" prepares a report with the book, the verdict and the reasons. Depending on your version, it is copied to your clipboard for you to e-mail, or opened as a draft GitHub issue. Opening the draft passes the report to GitHub to fill in the form; it is posted only when you submit it. GitHub issues are public and appear under your GitHub name.
- **Diagnostics.** "Copy diagnostic report" and "Save this page" put a report or a file on your own computer. The saved page has your name, delivery location and Amazon identifiers removed. Automatic removal can miss something, so look through the file before you share it.

There are no analytics, advertisements or tracking, and nothing is sold or passed on to anyone.

## Limited use

The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements. The same applies to everything noBookSlop reads on amazon.in: it is used only to check books and show you the result, it is not sold, it is not used for advertising or credit decisions, and no person reads it unless you send it to me.

## Changes

If this policy changes, the date at the top changes with it. If the extension starts to read, keep or send anything new, it will stop and ask you to agree again first.

## Contact

Questions about this policy, or about a book that was wrongly marked: email [talktohunney.bedjur@gmail.com](mailto:talktohunney.bedjur@gmail.com), or use the contact form at [hunney-bedjur.in](https://hunney-bedjur.in/#contact).

noBookSlop is not affiliated with or endorsed by Amazon. Its verdicts are estimates from public listing data and do not prove that a book was written by AI.
