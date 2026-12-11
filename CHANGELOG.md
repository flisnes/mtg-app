# Changelog

Testers: the app shows an "Update now" banner when a new version is published.

## 0.202.11

- **Changed: signing in asks first whenever this device holds anything.** When a device with data signs in to an account that also has data, the app asks before the account's copy replaces the device's. That check only looked at cards, sealed products, the wishlist, decks and trades. A device holding nothing but deck folders, card rules or history (add a card and remove it again before signing in, and history is all that is left) skipped the question: it downloaded the account and kept its old rows beside it, where no other device ever saw them. It now asks, whatever the device holds. A brand-new device still signs in without a question.
- **Under the hood: one description of each kind of data.** Cards, sealed products, the wishlist, decks, slots, folders, card rules, trades, history and price readings were listed in six places kept in step by hand: what syncs, what a device transfer carries, what "Delete all my data" empties, what a first sync uploads, how big a row may be, how each field is checked. Six copies of one decklist, each a card or two off: missing a spot lost data without an error, which is how a transfer once unfiled every deck. There is one list now and the rest read it, the server included. Your data does not change: 764,000 rows cleaned by the old code and the new came out the same, and a two-device sync and a device transfer run in the browser on both builds stored the same rows, byte for byte.

## 0.202.10

- **Fixed: deleting your data and signing back in brings your collection back.** Sign out, press "Delete all my data", sign in to the same account: the app said "syncing" and showed an empty collection, and it stayed empty. The device still remembered how far it had synced, so it believed it had everything and asked the server for nothing. Wiping the device now forgets that bookmark, and the next sign-in downloads the account. Replacing a device's data with a transfer from another device had the same flaw and gets the same fix: signing in afterwards asks which side wins.
- **Fixed: a sign-in that drops half way no longer offers to erase your cards.** If the connection failed right after the password was accepted, the app was left signed in but not joined, and Settings showed "This account already has synced data" with a red "Replace this device's data" button, even for an account with nothing in it. Pressing it emptied the device and downloaded nothing (measured: 3 cards before, 0 after). A sign-in now stores nothing until it knows what it is joining, and then stores all of it at once. One that fails leaves you signed out with your data untouched, and trying again works. Wrath of God should cost four mana, not one dropped connection.
- **Fixed: a session the server has ended shows as signed out.** When a session expired or was revoked, the app kept showing the account as signed in, with a "sync problem" that no retry could fix. It now signs the device out, says so in Settings and with a red dot on the account button, and fills in your username for you. Your cards and unsynced changes stay on the device and sync once you sign in again.
- **Changed: Settings says when a first sync is still going.** "Uploading this device's data" or "Downloading your account's data" until the first full sync is through. Offline right after signing in, it used to say "Everything is synced" about an account it had not downloaded yet.
- **Under the hood: "this device has joined the account" is stored, not guessed.** It used to be read off two settings rows that could disagree. One module now keeps an explicit phase (signed out, deciding, seeding, pulling, ready) and is the only code that changes it, and the sync engine runs only once the device has joined. 43 tests cover the sign-in decision table with a failure injected at every step. All three bugs were reproduced in the browser on the old build first. Devices that are already signed in carry over as they are.

## 0.202.9

- **Fixed: a card update reaches the search you have open.** When card data updated in the background, results already on screen kept the old list until you changed the query, and the Spoilers page kept its old set list until you left and came back. Both now refresh the moment the update lands, so a new set shows up where you are looking. No mulligan needed.
- **Fixed: an update is never downloaded twice.** Pressing "Check now" in Settings while the background update was already running fetched every changed file a second time, alongside the first (measured: 24 files, 48 downloads). An update banner left unanswered while another check did the work, or a trade opening during a card download, could do the same. Updates now take turns, and one that waited fetches only what is still missing. The one cost: a trade opened in the middle of a card data update gets its fresh prices when that update ends, not before.
- **Fixed: a search during an update cannot keep the old card list.** A search that began reading the cards just as an update finished could hold on to what it had read, and every later search used it until the next launch. A list read across an update is now thrown away and read again.
- **Under the hood: one owner for the installed card data.** Six caches were cleared from a hand-kept list, each built its own way, and the three ways to start an update each had their own lock or none. One module now lets a single update run at a time and tells every cache what changed when it ends; a cache is registered by being made, so the list cannot fall behind. Verified in the browser on the old and new build with the same script.

## 0.202.8

- **Fixed: a damaged order file can no longer freeze the app.** Purchase import read the file you picked on the same thread that draws the screen, and believed whatever the file said about its own size. A broken .xls of 55 KB could hold the whole app for eleven seconds and take over a gigabyte of memory on the way. Order files are now read in the background with a ten second limit, the .xls reader checks every size against the file it actually has, and a file far too big to be an order (8 MB for .xls, 2 MB for CSV, 20 MB for PDF) is turned away before it is opened. A bad file gets a sentence in the import panel in about a tenth of a second and the app stays usable throughout; a PDF that will not parse gives up after 45 seconds. Real Cardmarket and CardTrader orders read as before. Stasis is a fine card and a poor import.
- **Under the hood: the deck analysis and its reference suite deal from the same deck.** The analysis page and the tests that guard the simulator each put a deck together by hand (your rules over the shipped ones, token cards, the keep rule, goals, settings), in several places that could drift apart. There is now one assembly and both call it. The eighteen reference decks came out byte for byte the same, so no number on the analysis page moved, and a nineteenth deck built the way the page builds one now guards the assembly itself.

## 0.202.7

- **Fixed: typing `mv>=` no longer empties the list for a keystroke.** A search term with `>=` or `<=` and no number after it yet (`mv>=`, `pow<=`) was read as a name search for "mv", so the list went blank between typing the operator and typing the number. In the card search it found exactly one card, Archon of the Triumvirate, for the "mv" in its name. A half-typed term now filters nothing until its value arrives, the way `o:` and `mv:` already did. The "matches N cards" note under a card rule's criteria got the same fix.
- **Under the hood: the search grammar has its own tests.** 220 queries against a small pool of real cards pin every operator, negation, `or` and parentheses, quoting, half-typed input and the search fixes this changelog records.
- **Under the hood: `otag:` reads the tag list it is handed.** Card search, list filters, draw odds, the keep rule, card rules and goals each pass the tag list along with the query, so what a search means no longer depends on the list having loaded somewhere first.

## 0.202.6

- **Fixed: a deck's value is the same number everywhere.** The Decks list and a deck's value chart counted the Considering pile (and any priced tokens), while the deck's own header left them out. One dual land you were only considering could make the list and the chart read thousands above the header. All three now count the same cards: what the deck asks you to bring, without tokens, Considering or lands-box basics. On the chart, a card joins the line the day it moves out of Considering and leaves it the day it moves back.
- **Fixed: quick-add from search only offers zones the card can go to.** Searching from a Commander deck, every result row had a +Cmdr button, so a Storm Crow could be seated as your commander (tempting, but no) and a third card could be pushed into a full command zone. Tokens got +Main and +Maybe, and the `+` key put a token in the mainboard. The row now offers what the card sheet offers: +Cmdr only for a card that can be the commander or pair with the one already there, and a single +Token for tokens.
- **Under the hood: each rule lives in one place.** "Which cards count" and "where may this card go" were each written out in several spots that had drifted apart. Each is now one function with tests, and every screen reads it.

## 0.202.5

- **Fixed: a garbled reply from the server no longer breaks a screen.** The app used to take whatever the sync and trade server sent back at its word. A reply that was not what it should be (a hotel Wi-Fi sign-in page answering in the server's place, or a server out of step with the app) could surface as a raw error like "Unexpected token '<'", or fail later inside the screen trying to draw it. Every reply is now checked the moment it arrives. One that does not fit shows "The server sent a reply this app could not read", sync keeps your changes and tries again, and the rest of the app carries on. Counterspell, not board wipe.
- **Fixed: a damaged card data listing counts as "no update".** The file that lists the card data to download is checked the same way before anything is fetched from it, so a bad one leaves the cards you have alone.
- **Under the hood: unreadable replies show up in the diagnostics.** "Copy diagnostics" now names the request and the field that was wrong, once per problem and not once per retry.
- **Under the hood: a release check runs before every deploy.** It compares the version number, this changelog, the in-app "What's changed" list and the open source licence notices, and stops the deploy when one of them was forgotten.

## 0.202.4

- **Changed: a failed startup says which part failed.** Storage that will not open, a card database that will not load and settings that cannot be read each get their own line, with Retry and a "Copy diagnostics" button. Before, a storage failure was reported as a card database problem, and a settings failure went to the general error page, whose only way out was a reload.
- **Fixed: tapping Download twice no longer starts two downloads.** On first setup the prompt stayed up until the first progress arrived, so a second tap started the download again. The prompt now gives way to the progress bar on the tap.
- **Changed: a first launch shows "Starting up…" instead of a blank page** while the app looks up its server, which can take a few seconds on a slow connection.
- **Under the hood: startup is one sequence.** Server address, storage, card data and the setup flag used to be ordered by where their code happened to sit in three files. They are now the steps of one module, with a test for each step failing.

## 0.202.3

- **Changed: the scanner's text reader ships with the app.** The part of the scanner that reads the line at the bottom of a card (set, number, language) used to load its engine from the trade server on every launch. It now comes from the app's own site like everything else, and is kept on the device after the first scan, so it also starts with no connection. How a scan reads is unchanged: the engine and its data are the same files, byte for byte.
- **Safer: a scan no longer runs code from the server.** That engine runs with full access to the app's data on the device, so it should only ever come from where the app itself comes from. The server now hosts no code the app runs.
- **Under the hood: an old copy of the reader's data is removed.** Devices that have scanned before kept an unpacked 23 MB copy in browser storage. It is deleted once, on the next launch, and nothing else stored there is touched.

## 0.202.2

- **Fixed: one broken screen no longer takes the whole app with it.** When a screen failed to draw, the error page replaced everything, and reloading led straight back to the same screen. The error now stays inside that screen: the search bar and the tabs keep working, and leaving the screen clears it. The same goes for a screen whose code fails to download on a bad connection, where "Reload app" is the way out.
- **Fixed: startup no longer sticks on "Checking for card data…".** If the browser's storage refused to open, the app waited there forever. It now shows the error with a Retry button, and Retry works as soon as storage does. A rarer failure a step later, which left a blank page, now reaches the error screen.
- **Changed: the app asks the browser to keep its storage.** A browser may clear a site's data when the device runs low on space, and for anyone not signed in the collection lives only there. After setup the app now asks for persistent storage. Chrome and Safari decide on their own without showing anything; Firefox shows a permission prompt, and a "no" is not asked again for a week.
- **Under the hood: the launch chores run independently.** A failure in one (price snapshot, exchange rates, sync start, image cache) no longer skips the ones after it, and it lands in the diagnostics under the chore's name.

## 0.202.1

- **Fixed: a badly formed message could stop the trade server.** One malformed message to the trade relay took the server down, and every trade and device transfer in progress went with it until it restarted. The relay now answers such a message with an error and carries on.
- **Fixed: an unknown language code could replace the app with the error screen.** A card copy whose language was not a real language code, from an import or on another user's published list, made the app fail while drawing its flag. It now shows the raw code instead.
- **Under the hood: the tests run before every deploy.** A failing test now stops both the app and the server from being published.

## 0.202.0

- **Added: a server admin panel for the operator.** Settings now shows a "Server admin" entry for the operator account only. It opens a page with four sections: the server itself (uptime, memory, database sizes, whether registration is open), every account as metadata (when it joined, when it was last seen, how many devices sync, how much it stores, the size of its published lists, never the cards themselves), what is live on the relay right now (open trades, device transfers, sync listeners, counters since boot), and the price archive (last archived day with a warning when it falls behind, the daily and monthly jobs' last outcome, the backfill). From there the operator can run the archive or the monthly import on the spot, sign a user out everywhere, or delete an account. Everyone else sees nothing new; the server answers the admin routes with a plain refusal for any other account.

## 0.201.6

- **Under the hood: a safety net for the deck simulator.** Nothing changes in the app. The simulator behind the deck analysis now has a golden test set: eighteen fixed decks whose full results and game transcripts are stored and compared byte for byte on every test run, so the engine work planned next cannot quietly change a number. Five older check scripts that needed a full card database now run as ordinary tests too.

## 0.201.5

- **Changed: the server address is no longer baked into the app.** Trade, sync, accounts, card scanning and OCR all talk to one server, and until now its address was compiled into every build. If that server had ever moved, all of those would have broken on every installed phone at once, and the fix would have been a new app version that each phone had to accept. The app now reads the address from a small file published next to it when it starts, remembers the answer, and refreshes it on every start. Moving the server is a one-line edit on our side; your app picks it up the next time it opens. Nothing changes in what you see.
- **Fixed: the nightly data refresh can no longer fall asleep.** GitHub switches off scheduled jobs after two months without a commit, which would have quietly frozen card data, prices and the sealed catalog if the project ever went quiet. The nightly run now resets that clock itself.

## 0.201.4

- **Added: prices on grid tiles, if you want them.** Grid view has always shown the art alone; the price was a tap away on the card sheet. Settings → Prices now has "Show prices on grid tiles". With it on, every tile carries a small price chip in the corner where the copy count sits ("0,61 € ×2"), in your display currency, and the badges step up a notch so nothing overlaps. Off by default, so the clean grid stays the clean grid unless you ask.

## 0.201.3

- **Changed: one spelling for a copy's traits.** Wherever a copy, a slot or a wish is described in a line (the copy chips on the card sheet, "Your copies", the filing prompts, trade lines, the scan list, a slot's wants, a partner's wishes), it now reads the same way: condition, then Foil or Etched, then the language, then Signed or Altered, with the plain defaults left unsaid. A slot or wish that pins a finish says so even when it is nonfoil. Trade lines say "Foil" instead of "foil".
- **Changed: smaller things you might notice.** In a deck's search results, cards outside the mainboard are labelled "Command zone" and "Tokens" like the deck page itself. The favorite-deck picker on your profile is the same list sheet as the other pickers. Deleting a deck, binder or box asks the same question from its page as from the list, and both say "Deleted" afterwards. The draw-odds "At least" control and the trade offer list use the same stepper as everywhere else. The face-down card sheet in goblin mode and the history event sheet have a close button. Counts on the analysis pages, Settings and the import summary follow your display currency's region, like the prices next to them.
- **Internal.** The tail of the refactor arc: one printing-stacking fold behind the collection, deck and trade quick-pick stacks, one filing-copy builder, one printing sub-line, one day-key, one "drain across candidates" loop, one card-DB bulk read, one default-traits constant, one non-deck-card rule shared with the simulator, and the hand-rolled grouping, pluralising, local-storage and loading leftovers converted.

## 0.201.2

- **Fixed: search holds still while you add.** Tapping + on a search result no longer re-runs the search under your finger: the list stayed put only until the card you just added climbed a rank, which made the next tap land on the wrong card. Owned cards still win ties the next time you type.
- **Fixed: the Commander zone stops redrawing.** On a deck page, every keystroke in the deck's name and every sheet you opened redrew the Commander cards; now they only redraw when they change.
- **Fixed: undoing a big import is cheap again.** Undo and redo of a deck import wrote the deck once per card (60 cards, 60 deck writes); they write it once, like the import itself.
- **Fixed: small things.** A server error on the Community and profile pages shows its own message instead of a generic one. The Community header no longer jumps when you sign in. Opening a card sheet from a deck looks up your preferred printing once instead of twice, and the editions grid doesn't re-sort on every repaint. In the scanner, a late edition read on a tray you've scrolled, and a −1 tap after a quick +1, both read the latest tray and session instead of a stale one.

## 0.201.1

- **Fixed: purchase import, the follow-up.** An order line of a thousand euros or more was read as 1% of its price (1.234,56 came out as 12,34); both the German and the English way of writing thousands are read right now. A CardTrader packing slip in dollars or pounds is refused like the XLS already was, instead of being saved as euros, and a Cardmarket PDF in another currency says so rather than "No cards found". Unticking a line in the review really leaves that copy alone, also when you import the order again with a date. Japanese and Chinese lines from CardTrader get the right language. A damaged or cut-short .xls says "Couldn't read this .xls file" instead of a cryptic error, and cells holding formulas are read. The review lists the order's lines the way the scanner and the import questionnaire do, with each card's picture, and shows prices in your display currency, like "bought for" on the card sheet. It also says that the import can't be undone from Collection history. If ticked cards were added but the history update then failed, the message says exactly that. A PDF import keeps working offline right after an app update. The licence notices under About credit each library by its real copyright line.

## 0.201.0

- **Added: import your purchase history.** Import has a new Purchase history section: pick an order from Cardmarket (the CSV or the PDF of the purchase page) or CardTrader (the XLS export or the PDF packing slip), and the app works out which of your copies it was and sets when you bought each card and what you paid. That's the number the card sheet measures "up 40% since you bought it" against, and the date "owned since" reads. It works for cards you have since traded away or sold too: their history is corrected without putting them back in your collection. Nothing is saved until you've looked it over: each card shows its date and price as saved now next to what the order sets them to, cards already up to date are folded away, and you can untick any line (or select none and pick a few). Cards from the order you never registered are listed separately, with a note when you have them in another edition or finish. Tick the ones you have and they go through the usual "already in your collection?" and "where do these live?" steps, so a card your scan saved as foil can be swapped for the nonfoil copy you actually bought. A Cardmarket CSV and a CardTrader XLS carry no purchase date (CardTrader's order code has it, so that one is filled in for you), so there's a date field to fill in; leave it empty to set just the prices. Importing the same order again, or its CSV after its PDF, updates the same copies instead of counting them twice. The seller's grade is shown next to yours but doesn't change your copy. Shipping isn't spread over the cards, and only orders in euros can be read so far.

## 0.200.17

- **Changed: the deck, binder and box page, reshuffled.** Under the hood, the page is split into smaller pieces: the zones, the bulk actions and their sheets, copy and paste, the "add missing cards to wishlist" sheet and the import panel each live on their own, and only one sheet at a time opens over the page. Typing a deck's name or opening a sheet no longer redraws every card on the page. Filing a card away from its card sheet now says "Added 2 cards to deck", same as filing a selection. Selecting, moving, tagging, filing, pasting, exporting and scanning into a deck should all work exactly as before; if something on a deck page acts up, tell us.

## 0.200.16

- **Changed: the card sheet, reshuffled.** Under the hood, the card sheet is split into smaller pieces: which buttons and fields each kind of sheet shows, the form, the saves, the art, the traits row, the action row and the sheets that open on top of it each live on their own. Two small things you might notice: switching to an edition that has no foil and back again keeps your copy's foil finish, and "Not here? Add a copy" on a deck card opens without reading every edition of the card a second time. Adding, editing, filing and the price chart should all work exactly as before; if a card sheet acts up, tell us.

## 0.200.15

- **Changed: the scanner, reshuffled.** Under the hood, the camera scanner is split into smaller pieces: the session, the tray, the re-scan diff, the settings popover, the lock ring and the session list each live on their own. The tray's cards no longer redraw ten times a second while the hold bar drains, and the scan settings stop re-reading every edition of the card in frame each time the reader reports in. Dropping card images on a page no longer downloads the camera code with it. Scanning, pins, auto-add and re-scans should all work exactly as before; if a scan acts up, tell us.

## 0.200.14

- **Fixed: "bolt" finds Lightning Bolt.** Best match now ranks a card that has your word as a whole word ahead of one that only starts with it, so "bolt" puts Lightning Bolt with the other Bolts instead of behind every Boltwave and Boltfire, and cards you own come first among equals. With a Lightning Bolt in your collection, it is the first result.
- **Fixed: Find a partner.** The Commander section's Find a partner button opened a normal search instead of the list of legal partners. It shows the partners again.
- **Changed: search tidy-up.** The empty search screen lists your recent searches, so you can rerun one without typing. The search bar has one close button instead of two X's side by side. Under the hood, the search bar is split into smaller pieces; every way into search should open it exactly as before.

## 0.200.13

- **Changed: the trade pickers stack printings too.** With Stack printings on, "Add cards you give" and "Add cards you get" show one row per card instead of one per edition and grade, with the copies for trade summed ("2 editions · 6 for trade"); tapping it starts from the edition your printing preference picks. The stack button now sits beside the tradelist in both pickers. Trade history and the balance suggestions show each card's set and number like the rest of the app, and the recent trades on the Trade page look like the rows in Trade history. Under the hood, the two pickers are one, and the trade screen is split into smaller pieces. If a trade acts up, tell us; nothing about how trades work should have changed.

## 0.200.12

- **Changed: list screens share their plumbing.** The deck list's format and color filters now light up when they are hiding decks, like the filters on Sealed, Price movers and Edit history already did. Under the hood, the wishlist's select bar, every filter dropdown, the sorts on Sealed, Price movers and the deck list, and the remembered view, sort and recent-search settings each run on one shared piece instead of a copy per screen. Nothing else should look different; if a sort or a remembered setting acts up, that's on us.

## 0.200.11

- **Changed: Settings you can find your way around.** Settings now opens with a row of jump links (Account, Prices, Filing, Your data and so on), so you no longer scroll five screens to reach the bottom. Deleting your account or all your local data asks in the same confirm sheet as every other irreversible action, instead of swapping the button for an inline "Yes, delete". Agent connections are hidden on phones, where they can't work anyway (still shown if you switched them on). On Community, the rows/stacks switch got proper icons instead of ⇄ and ≣. Under the hood, the account pages share one sign-in gate and one way of loading from the server, and your own profile is cached on the device, so opening a deck no longer downloads your whole profile just in case you tap Share. Tapping Share still checks the server when the deck isn't in the cache yet.

## 0.200.10

- **Changed: one picker, one tile, one row.** The deck/binder/box picker, the folder picker, the emblem's set and card-art lists now share one list component; the edition grid and the "your copies" grid share one tile; the scan list, the "not in your collection" tick-lists and the import fix-a-line search use shared rows. On screen: scan list thumbnails are smaller images and load as you scroll, and the import search results look and behave like every other card list. Same spells, fewer copies of the card.

## 0.200.9

- **Changed: every sheet closes the same way.** Each sheet now has its ✕ in the top-right corner, including Sort and filter, File away and a sealed product, which had none. The main button always sits bottom-right (Sort's Done and the price chart's Close used to drift left), a sheet that only had a Close button just keeps the ✕, and Remove on a sealed product is outlined red like every other delete. The plus/minus counters in the scan list, trade stacks and sealed products are now the same control as the card sheet's, picked options look alike in every tab row and sort chip, and Escape closes an open ⋯ menu instead of the whole card behind it. The full-screen card view no longer closes on the same tap that opened it. Same deck, sleeved to match.

## 0.200.8

- **Changed: one import panel everywhere.** Pasting a list into your collection, tradelist, wishlist or a deck now uses the same panel. Condition, finish and language are proper labelled pickers instead of tiny browser dropdowns, the grey "Choose file" button is an Upload file button, and Analyze sits on the right where your thumb expects it. Under the hood, four copy-pasted import panels became one.

## 0.200.6

- **Fixed: device transfer keeps every deck line.** Moving your data to a new phone merged deck lines that only shared a card and a zone, so a deck holding two printings of the same card came out with one line, and your own Islands folded into the "any printing" ones from the lands box. Each line now arrives as its own line. Under the hood, a sweep of small shared helpers (counting, plurals, color names, menu rows) replaced dozens of copy-pasted versions; the trade history list now shows dates in the same format as the rest of the app.

## 0.200.5

- **Internal: the card-edit code, sorted into drawers.** Nothing changes on screen. The one 2,800-line file that every collection, wishlist, deck, trade and undo edit went through is now a dozen smaller files, one per kind of thing you edit, so the next fixes touch less and break less. The test net from 0.200.3 stayed green and a full two-phone trade still completes. Like sorting bulk into binders: same cards, easier to find.

## 0.200.4

- **Internal: the card-edit code, tidied.** Nothing changes on screen. Every write to your collection, wishlist, decks and trades now goes through one shared path instead of thirty hand-written copies of it, about 360 lines lighter. Two small speedups fall out of it: committing a scan or an import no longer reads your whole collection and wishlist to add a single card, and moving many cards between zones of a deck stamps the deck once instead of once per card. Last release's test net caught nothing, which is the point.

## 0.200.3

- **Internal: a safety net under every card edit.** Nothing changes on screen. Every function that writes your collection, wishlist, decks, binders, boxes, trades and history now has an automated test pinning what it does today, including undo and redo. The next releases rework that code to make it faster and smaller, and these tests catch it if anything you rely on shifts on the way. Counterspell held up, just in case.

## 0.200.2

- **Changed: a bit less to download at launch.** The words and tables behind the deck behavior editor (what a card does in your deck) used to ride along with every start, even if you never open deck analysis. They now load with deck analysis, which takes about another 13 kB off the first download. Your written rules sync and transfer exactly as before.

## 0.200.1

- **Changed: faster start.** The app downloads about a sixth less before the first screen shows (roughly 58 kB less over the wire). Settings, Sealed products, Price movers, Spoilers, Community, profiles, the history pages, Import and Export, the price and value charts and the agent connection code now load the first time you open them instead of on every launch. After the app is installed they come from the offline cache, so nothing waits on the network. Lighter than a Mox, and almost as fast.

## 0.200.0

- **Changed: deck pages get to the cards faster.** The top of a deck used to stack the format picker, the owned count, a full legality box and the lands row before the first card, so on a phone you saw the commander and little else. Now it is one row: "Commander · 55/65 owned · Not legal 65/100". Tap it to open the format picker, the full list of legality problems and what the missing cards cost. A legal deck gets a small green "Legal" chip instead of a full-width bar. The land count beside it opens deck analysis straight on the Mana tab. An "Add cards" button replaces the "Search above to add cards" hint and opens search ready to add to this deck. The deck's options menu is grouped (the deck, its cards, then archive and delete) with Deck analysis at the top. Binders and boxes get the same short header. No more scrying past the header to find your cards.

## 0.199.0

- **Changed: labelled add buttons and Undo after adding.** The card sheet you open from search used to offer two bare icons next to "+Collection". It now reads "+ Trade", "+ Wish" and "Add to collection", all on one row on a phone. Cancel is gone from that row since the X at the top already closes the sheet, and when you step into adding from a card you were only reading, Back sits beside the card name. After an add, the sheet still flashes "Added to collection" and closes, and then a toast says "Lightning Bolt added to collection" with an Undo button for four seconds. Undo takes the card back out and removes the entry from your history, same as undoing it there. The quick-add buttons on search result rows get the same Undo toast. Mulligans to a better seven are now free.

## 0.198.15

- **Changed: list rows put the card name first.** In list view the name now gets the whole top line, and the mana cost moves down beside the set, so "Atraxa, Grand Unifier" is no longer "Atraxa, Gr..." next to five pips. The for-trade count, filed and language badges sit beside the name instead of inside it, so they never get cut off. Set and copy details run onto a third line instead of stopping mid-word, the copy count sits under the price, and a card with no price says "no price" instead of a lone dash. Stacked rows lead with "3 editions", and someone else's shared deck now shows mana costs and prices like your own. Reads cleaner than a Brainstorm on turn one.

## 0.198.14

- **Changed: one vocabulary for counts, values and icons.** Every list now counts the same way: "176 cards · 70 unique" on Collection, Tradelist, Wishlist and Sealed (the second half drops out when every line is a single copy), and the deck list says "60 cards · 15 side" instead of "60 / 15". Value headers just say "Value", and "Owned value" only shows up where the deck is missing cards. The collection's "incl. N sealed" only counts boxes that actually have a price. Dates and big numbers on About and in history follow the same region as your currency, so no more "02/10/2026" beside "0,00 €". A solo trade no longer asks you to pick from a tradelist that doesn't exist, and an empty trade no longer glows green as "balanced". The list/grid/stacks toggle, back links and menu arrows are drawn icons instead of text symbols, Stack printings has its own layers icon instead of the copy glyph filed cards wear, Trade history has a receipt, and Collection history is a clock everywhere. Em dashes have been exiled from the UI text like a Swords to Plowshares to the face.

## 0.198.13

- **Fixed: six layout bugs.** Recent searches now sit under the Collection / Tradelist / Wishlist chips instead of on top of them. Spoilers opens on the newest set that actually has cards, not an upcoming one with nothing in it, and set symbols no longer flash a hollow box while they load. The deck card sheet leaves room under Tags, an empty deck's sort and view buttons share one line, the sealed product +/- buttons have their glyphs centred, and Delete deck sits below a divider instead of right under Archive. Fewer misclicks, fewer accidental Armageddons.

## 0.198.12

- **Changed: bigger tap targets, clearer purple.** The toolbar buttons (search, Select, Sort, Stack, list/grid) are now one height so they line up, and the sheet close X, quantity steppers, chips, back links and checkbox rows are all big enough to hit with a thumb on the first try. Purple buttons are a shade deeper so their white text reads better, purple text and icons are a shade lighter so they stand out on dark panels, and red warnings got the same treatment. No more squinting at "Select all" like it's the fine print on a Chaos Orb.

## 0.198.11

- **Fixed: Community pages reload in a blink.** Someone's trade and wishlists (which can run to megabytes), their profile, the member list, your trade matches and price charts are now remembered by your browser and only downloaded again when they actually changed. The server also does less work per sync and per profile visit.

## 0.198.10

- **Fixed: price history is read once, not three times.** Mover arrows on your cards, sorting by value change, the collection value chart and Price movers each used to load every card's full price history on their own, and again after every price update. They now share one copy, loaded only while one of them is on screen. Same arrows, same order, same chart, less waiting on big collections.

## 0.198.9

- **Fixed: less busywork behind the deck list.** The Decks page used to look up every deck's cards one deck at a time to show its size and colors; it now does one lookup for the whole list. The wishlist, trade screen, price movers, tag picker and "where do these live?" picker read the same shared copy of your cards instead of each fetching their own. Nothing looks different, it just has less to do.

## 0.198.8

- **Fixed: the app keeps up during a sync or a big import.** Every write used to make the collection redo its full card lookup, and the deck page and card details each re-read your whole collection on top of that. A burst of changes now lands as one update, and those screens read the shared owned counts instead. Single edits still show up instantly.

## 0.198.7

- **Changed: bulk actions are in sight.** Pick a card in select mode and the bar shows its two main actions right away (File away and Add to tradelist, or Move to on a deck), with the rest under More. No more hunting for a tiny chevron. The close button and every action are now easy-to-hit 44px targets.
- **Fixed: the select circle no longer covers the card name.** It moved to the top-right corner of the art, clear of the name and the mana cost.
- **Fixed: hovered and selected look different.** In select mode the keyboard/mouse cursor is a white ring, so a card under the cursor no longer looks selected when it isn't.
- **Fixed: the floating Select button no longer hides the last card** in your collection or the bottom of a deck, binder or box page.

## 0.198.6

- **Fixed: the tab bar always knows where you are.** Binders, Boxes, Wishlist, Settings, Import and the rest of the screens off More used to light up no tab. Now every screen highlights the tab it belongs to.
- **Added: a way back.** Screens reached from More have a "‹ More" link above the title, Import and Export have "‹ Collection", and the deck analysis page uses the same "‹ Deck" link as everywhere else.
- **Changed: Keyboard shortcuts on More** is now a full-width row with its own keyboard icon, and it's hidden on phones and tablets, where there's no keyboard to press them on.

## 0.198.5

- **Changed: connecting to a trade tells you what's going on.** "Start a trade" and "Join" used to show a bare "Connecting…" for up to a minute on bad wifi, with no way out. Now there's a spinner, "Joining ABC123…" with the code you typed, and a Cancel. After about eight seconds without the server it says it can't reach it and offers Retry or Trade solo instead, while it keeps trying in the background.
- **Fixed: a wrong join code says so.** Joining with a code that doesn't match a trade now reads "No trade with the code …" instead of the server's terse error, and a full trade says someone already joined it.
- **Fixed: a dropped connection mid-trade no longer hides the board.** The trade stays on screen with a small "Reconnecting" banner until the connection is back. Before, the whole page was replaced by "Connecting…", and a creator who had started ahead got bounced back to the invite screen.

## 0.198.4

- **Fixed: restoring a backup merged wishes it shouldn't.** A foil and a nonfoil wish for the same printing (or two that differ on condition or language) came back as one line, losing the second one's preferences. They stay separate now.
- **Fixed: editing a deck's cards moves it up.** Changing a card's count or removing it now counts as editing the deck, so it rises to the top of Decks like every other edit does.
- **Fixed: wish quantity changes go in History.** Raising or lowering a wish's count is logged and can be undone, same as the collection.
- **Fixed: pressing Enter** to create a folder or add or rename a tag now gets the same error message and double-tap guard as the button.

## 0.198.3

- **Changed: price bookkeeping does its work once a day.** Every launch used to re-read your whole collection and all its price histories just to find out today's prices were already recorded. Now a second launch the same day skips that, and the cleanup of old histories runs weekly. A card added since the morning still gets today's price on the next launch.
- **Changed: opening a card while signed in is lighter.** The server's price history is fetched once per card per day, and saved only when it adds something, so reopening a card no longer makes the Collection behind it recount every price flag. The collection total no longer loads the sealed product catalog just to price your boxes, Price movers no longer re-reads everything when you change the time window, and a deck's value chart reads only its own cards' history.

## 0.198.2

- **Changed: launches faster, less data on every open.** Opening the app used to read the whole card database before you typed anything, and asked the server for the same update file five to seven times. Now it asks once, and an unchanged file comes back as a tiny "not modified". Search reads the card data the first time you search, and `set:` and `otag:` load their lists when you start typing one. The daily price update no longer throws away the search data it never changed.
- **Fixed: `otag:` on your collection went dead after a card data update.** Filtering a list by oracle tag stopped matching anything once card data updated in the background, until you restarted the app. Being offline the first time you used `otag:` did the same; it now tries again a minute later.

## 0.198.1

- **Changed: sealed lookup names boosters too.** "Find sealed products with this card" used to list only products with fixed contents, like precons and Secret Lairs. It now also lists every product you could open the card from: booster packs whose sheets can show it, plus the boxes, cases, bundles and prerelease kits holding those packs. That answers the question that matters for cards outside the main set: Experimental Confectioner (WOE #314) only turns up in Wilds of Eldraine Set Boosters, so Set Booster packs, boxes and bundles are listed and Draft Boosters are not. Booster contents come from MTGJSON's booster sheets, so sets it has no sheets for still only show fixed-content products.

## 0.198.0

- **Added: foil prices, day by day.** Until now only the plain price of each card was recorded over time, so a foil's chart and trend showed how the nonfoil version moved. The server now archives foil prices too, and backfills the last three months of them. Open a foil copy and the sparkline, the price chart and the "since you paid" change follow the foil price, with the paid line back on the chart. The collection value chart uses a foil's own price on the days we have one, and the plain price scaled by today's foil premium before that. Your device also records foil prices for the cards you hold in foil, so this works signed out too, from today on. Until a card has foil readings the chart keeps saying it is showing the plain price.
- **Added: older price history.** Signed in, a card's price chart can reach back years. A "Since 2021" (or later) button puts monthly prices in front of the daily line: the median price of each month, for the months an old MTGJSON price snapshot survives (late 2021, spring 2023 and July 2025). There is nothing public to fill the gaps between them, so those stretches are a straight line and the chart says so.

## 0.197.3

- **Fixed: "Any printing" ignored your printing preference.** A wish or deck slot set to "Any printing" showed the card's newest printing, whatever your preferred printing setting said. That put set promos (Roiling Canopy PFRA #187p) and Secret Lair drops (Grim Hireling SLD #2493) on your wishlist tiles, in the card sheet, and in the wishlist's total value. They now wear your preferred printing, same as search results: FRA #187 and CLB #755 on "Newest normal printing".
- **Fixed: "Newest normal printing" picked The List.** A collector number with letters in it is almost never the ordinary card: The List's "AFC-25", a set promo's "187p", a foil-only "281★". "Newest normal printing" now skips them when the card has a plain-numbered printing, which moves about 2,300 cards off The List and onto the set they came from. "First printing" keeps lettered numbers, since Fallen Empires and Homelands number their ordinary art variants "30a" and "30b".

## 0.197.2

- **Fixed: "Newest normal printing" picked chase variants.** Locke, Treasure Hunter showed as its borderless FIC #475 instead of the plain #87. Two reasons. Scryfall tags a printing "surge foil" when only its foil copies are, which made the plain #87 look like a variant; a printing that also comes nonfoil now counts as plain. And when every copy in a set is a variant, the lowest collector number wins, instead of whichever one Scryfall dated last. "First printing" follows the same rules. Over a thousand cards change, mostly toward the plain number (9ED #281 instead of #281★) or a newer set instead of a late-dated reprint in an older one.

## 0.197.1

- **Changed: Auras in the deck simulator behave like Auras.** An Aura now waits in hand until you control a creature, goes on the creature that would swing hardest with it as it resolves, and stays there. When that creature leaves the battlefield the Aura goes to the graveyard with it (and its own "when this is put into a graveyard" rule fires, so Rancor still comes back). Until now an Aura could be cast onto an empty board and sat there forever, hopping to whichever creature was biggest. Equipment is unchanged: it stays on the battlefield when its creature dies and goes on the next one. The goldfish trace says which creature each Aura and Equipment is on ("Puts Rancor on Grizzly Bears", "Equips Grizzly Bears with Sword") and when an Aura is lost.

## 0.197.0

- **Added: opponents at the simulated table.** The deck simulator no longer plays against nobody. Under "How it plays the deck" on the Model tab, a new "The table" section seats up to three opponents (three by default in Commander, none in 60-card formats), sets their pace (a spell a turn, a spell or two, two a turn) and how readily they pay a tax. Each opponent draws and casts after your turn, about half their spells are creatures that land on their board, and nothing of theirs attacks or blocks. That is enough for the cards that were an honest zero until now: Rhystic Study, Mystic Remora, Esper Sentinel and Smothering Tithe draw and make Treasures off the table at the pay rate you set; Sheoldred, Consecrated Sphinx, Underworld Dreams and Nekusar fire off their draws; Suture Priest off their creatures arriving; Blood Artist, Syr Konrad, Black Market and Massacre Wurm off their creatures dying; Grave Pact, Dictate of Erebos, Butcher of Malakir, Fleshbag Marauder, Plaguecrafter and Innocent Blood make them sacrifice; Windfall and Wheel of Fortune wheel them; Kaervek and Kambal punish their spells. All of those ship as default rules. The context bar chip says when the table is not the default, and the goldfish trace writes the opponents' turns down beside yours, with their creature counts in the board header.
- **Added: a third interaction setting, "Hold answers for what they answer".** It is the new default. Counterspells (read off the card: "Counter target spell", creature or noncreature) stay in hand with their mana up and are cast on an opponent's turn at the first spell costing three or more they can hit; creature removal ("Destroy target creature", "Exile target permanent", -N/-N) waits until an opponent has a creature, then takes one off the fullest board. Every other instant is cast as before. "Cast instants on sight" and "Hold every instant up" are still there; with nobody at the table, the new setting behaves like the old default. The Model tab says how many spells the table cast and how many your deck answered.
- **Added: card rules can watch the table.** Four new triggers ("When an opponent casts a spell", with t:creature or -t:creature to narrow it, "When an opponent draws a card", "When a creature an opponent controls enters" and "When a creature an opponent controls dies"), an "Unless they pay N" switch on them, two new steps ("Each opponent sacrifices X creatures", "Each opponent draws X") and two new amounts ("your opponents", "opponents' creatures"). A rule written on a trigger this build does not know is dropped by older builds, so nothing runs wild on a phone that has not updated yet.

## 0.196.0

- **Added: drag card images into the app (desktop).** Drag a card picture off Scryfall or Gatherer, or a handful of image files off your disk, and drop it anywhere on your collection, a deck, binder or box, your tradelist or your wishlist. A Scryfall image or card link names the exact printing straight away. Anything else is matched by its art with the same index the camera scanner uses, and when several printings share the art the bottom line of the card picks the edition. Every card lands in a review list first: fix the edition or quantity with a tap, keep dropping more, then add them all through the usual questions. A site that won't let the app read its image says so; save the picture and drop the file instead.

## 0.195.0

- **Changed: sort and filter live behind one button.** The Filed dropdown, the Sort dropdown and the direction arrow above the collection used to take two rows of a phone screen before the first card. They are now a single button reading the current order ("Price ↓", or "Name ↑ · Card type" on a grouped deck page) that opens a sheet with every choice laid out as chips: where cards are filed, what to sort by, which direction, and on deck pages what to group by. The button turns purple while a filter is hiding cards, the way the dropdown used to. Same on the wishlist, tradelist, decks, binders, boxes, search results, sealed products and price movers.

## 0.194.0

- **Added: stack printings.** A new button beside the list/grid switch (and the S key) folds every copy of a card into one tile, whatever edition, finish, condition or language it is: two Beta Bolts, three from Modern Masters and five from M10 read as one Lightning Bolt at x10. The tile wears the edition your printing preference picks out of the ones you own ("latest" means the latest you hold), shows the pile's total value, and carries the for-trade count, foil sheen, language flag and filing badge if any copy has them. The header counts cards and copies instead of entries. Tapping the tile opens one copy with a strip of chips for the others, so you can step between your editions without leaving the sheet. Ticking a stacked tile in Select mode selects every copy under it. Works on the collection, the tradelist, search scoped into either, and decks, binders and boxes, where two slots of the same card become one line. Off by default; the setting follows you across every screen.

- **Added: the deck simulator reads the other ways to cast a card.** Evoke, foretell, plot, warp, madness, convoke, delve, flashback, escape, suspend, retrace and mayhem are read straight off the card's keyword lines (kicker too, once a rule on the card reads "the times it was kicked"). A Mulldrifter out of reach is evoked for its two cards; a Behold the Multiverse is foretold on a turn with two mana spare and cast for its foretell cost the turn after; a plotted card is cast for free later; a warped creature comes in cheap, leaves at the end step and is cast again from exile; convoke taps your spare creatures for the generic part and delve exiles graveyard cards for it; a discarded madness card is cast the same turn. The simulator takes the cheap way in only when the mana cost is out of reach, and sets a card aside only with mana nothing else wants. All of these are also options under "Cast it another way" in a card rule.
- **Added: "as an additional cost, sacrifice a creature" is a real cost.** Village Rites, Deadly Dispute and Diabolic Intent wait in hand until there is something to sacrifice; a card with no rule of its own sacrifices the least useful match as it is cast, and a card with a rule leaves the sacrificing to the rule.
- **Added: impulse draw.** A move into exile in a card rule can say "playable this turn" or "playable until the end of your next turn": the cards sit in exile and are cast from there while the turn lasts, which is what Light Up the Stage, Reckless Impulse and Wrenn's Resolve do. Their shipped rules, and Prosper's, Outpost Siege's, Gwen Stacy's and Mind's Desire's, are rewritten that way instead of as a plain draw. A land exiled this way is not played, and whatever goes uncast stays in exile. The goldfish trace names every one of these as it happens.

## 0.192.0

- **Added: a Plan tab on the deck analysis page.** Write what the deck wants to have done by a turn, as goals with several parts at once: "four lands on the battlefield and a creature cast by turn 4", "my commander cast and a ramp piece out by turn 4", "a card with mana value 8 or more cast by turn 8". The simulator reads every goal at the end of each turn and shows how often its games get there, by turn, with presets to start from and the card search syntax for which cards count. The Overview gets a Plan row. Goals also steer the games: a search or a look in a card rule (yours or a shipped one) now fetches the first piece the plan is missing, within what the card can find, instead of a random match. Goals are kept on the device beside the play style and keep rule.
- **Added: the Bracket tab reads the clock.** How often a goldfish has one opponent dead by each turn (the damage dealt reaching a starting life total, or ten poison), the bracket that speed reads as (a kill by turn 5 in half the games is Optimized, by turn 7 is Upgraded), and what would move it. The higher of the cards and the clock names the bracket; the Overview row says the speed too.
- **Added: card rules can look at the top cards instead of searching.** A move off the library can say "look at the top N": the matches among them are taken and the rest go to the bottom in a random order, or into the graveyard when the card says so. Muxus looks at six for Goblins, Gishath at X for Dinosaurs, Commune with the Gods at five and bins the rest. The goldfish trace names what it looked at.

## 0.191.0

- **Added: copies in the deck simulator.** A card rule can now say "Copy a permanent you control": a token copy of your biggest creature (or whatever the criteria name), with keywords the copy gains and "sacrificed at the end of the turn" for Kiki-Jiki and Splinter Twin, or "this card enters as the copy" for Clone. The copy is that card for everything, so a copied Avenger of Zendikar makes its Plants and a copied Solemn Simulacrum draws when it dies. Rite of Replication, Kiki-Jiki and Clone are the first three; spell copies and token doubling are not in yet.
- **Added: a Bracket tab on the deck analysis page.** For Commander decks it counts what the Commander Brackets ask about, straight off the cards: Game Changers (Scryfall's list, which updates with the card data), mass land denial, extra turns and tutors, and names the lowest bracket those counts fit, with the cards behind each count. It is a floor set by the cardboard: two-card combos and how fast the deck wins are not read yet, and it says so. The Overview gets a Bracket row.
- **Changed: a few places the simulator used to err high.** Mana that scales with the board ("Add {G} for each Elf you control", Gaea's Cradle, Everflowing Chalice's counters) now counts what is actually out instead of a flat one. A rock whose color you choose as it enters (Coldsteel Heart, the Thriving lands, Chrome Mox) is one of your deck's colors, not all five; Chrome Mox also costs you the imprinted card. Mahadi's Treasures arrive at your end step for the creatures that died that turn, as printed, through a new "creatures that died this turn" amount. A Clue or Food found by name cracks like the catalog's. And cards that tax you as well as the table (Thalia, Rule of Law, Winter Orb) are now flagged on the Model tab, since the simulator does not apply their tax to your own spells.

## 0.190.0

- **Added: the deck simulator counts life and poison.** Lifelink, infect and toxic are read straight off the card: a lifelink creature's hits gain you life, infect hits are poison instead of damage, toxic adds poison on top. Your life total and the opponent's poison counters are tracked through the game, the Flow tab shows both (poison as a third line on the damage chart, ten being the game), and the goldfish trace says when they move. Card rules get a "When you gain life" trigger (Ajani's Pridemate, Archangel of Thune, Sanguine Bond), a "life gained this turn" amount, and a "Give X poison counters" step.
- **Added: cost reduction.** A "While it is on the battlefield" rule can say "Spells cost X less" for the spells you name (Medallions, Goblin Electromancer, Animar with "the counters on it"), and a printed "Affinity for artifacts" is read off the card. The discount comes off the generic part of the cost, the trace says "for 1 less", and castable-on-curve odds follow it.
- **Added: the small grammar the card reviews kept asking for.** "This card" on a +X/+X step (prowess), +X/+0, criteria on a pump inside an ability, counters on each of your creatures, "What woke it" as an amount (the life gained, the entering creature's power, the cast spell's mana value), a condition on a standing effect (Serra Ascendant's thirty life), a beginning-of-combat trigger, tokens that enter tapped or attacking, and "Only once each game" for Sagas and the like. Pre-written rules for the Medallions, Electromancer, Baral, Animar, Pridemate, Archangel of Thune, Sanguine Bond, Vito, Soul Warden and friends, Serra Ascendant and Warstorm Surge.

## 0.189.2

- **Fixed: you can no longer join your own trade.** Entering your own code on a second device signed into the same account, or in a second tab on the same device, used to put you on both sides of the trade. The relay now turns that join away with a note that the other person enters the code. Nothing changes for "Trade solo", which is still the way to record a trade with someone who isn't on the app.

## 0.189.1

- **Fixed: the app no longer crawls while card data downloads or the account syncs.** Opening the deck list could take a minute and a deck page several, because every screen re-read its data after each of the hundreds of small writes an update or a sync makes, and each re-read queued behind the next write. Card-data updates now install quietly and tell the screens once, at the end. Account syncs write each page in one go instead of row by row, and a full re-pull of the account lands in a single write.
- **Fixed: a release that adds a deck zone, a format, a finish or a card rule no longer makes every device re-download the whole account.** A phone on an older build keeps those values as they are, and shows them once it updates. Until then an unknown zone's cards stay out of sight and an unknown format checks no legality, which is the safe direction. This is what caused most of the slow syncs after recent updates.

## 0.189.0

- **Added: the deck simulator reads Equipment and Auras.** "Equipped creature gets +2/+2", "+1/+1 for each artifact you control", haste, vigilance and double strike are read straight off the card, and the bonus sits on whichever creature would swing hardest with it while the Equipment or Aura is out. Swords, Colossus Hammer, All That Glitters, Lightning Greaves and Rancor all count in combat damage now. Deliberately not read: reconfigure, living weapon (those keep their shipped token rules), bonuses behind "as long as", and Auras that are not plainly "Enchant creature". The Model tab shows the reading under each card, and the goldfish trace says how much of a swing came from attachments.

## 0.188.0

- **Added: a Considering section in every deck.** Park the cards you might play there. They never count toward the deck's size, legality, value or the "missing cards" wishlist, but they can still be filed in the deck like any other card. Add them with +Maybe in search or "Add to considering" on the card, or move a card there from its zone. Deck imports read "Maybeboard" and "Considering" sections into it.
- **Added: a Companion zone for Commander decks.** Companion cards get a "Set as companion" button (and +Comp in search). The companion is checked against its deckbuilding rule and the commander's colors, but does not count toward the 100. Setting a new companion moves the old one to Considering.
- **Changed: Commander decks no longer have a sideboard.** Cards already in one move on their own the next time you open the deck: a companion becomes the companion, everything else goes to Considering. Switching a deck to Commander does the same, and switching away from Commander puts the companion back in the sideboard.

## 0.187.1

- **Fixed: the card data download no longer flickers.** Cards are downloaded and installed at the same time, and the status line used to flip between "Downloading card data" and "Installing cards" many times a second. It now shows the download counter until every chunk has arrived, then switches to installing once. Download speed is unchanged.

## 0.187.0

- **Added: four more deck formats.** Premodern, Cube, Dan-dan Variant and Judge's Tower join the format picker. Premodern is a real sanctioned format, so decks set to it get the full legality check (bannings, 60-card minimum, 4-copy limit) and the card legality sheet gains a Premodern row. Cube, Dan-dan Variant and Judge's Tower are kitchen-table formats with no official card pool, so they run no checks at all, same as Casual.
- **Changed: Commander moved to the top of the format list,** right after Casual, instead of sitting at the bottom.

## 0.186.0

- **Added: agent tools now support filtering with the app's search syntax.** The `get_collection` and `get_container` agent tools accept a `query` parameter (e.g., "id:b t:creature pow<=1", "o:sacrifice -t:land", "set:neo is:foil") to filter results using the same matcher as the collection screen's search box. Printing terms like `:foil` match the row's own printing.
- **Added: creature power and toughness in agent card rows.** Card rows returned by agent tools now include `pt` as a single "2/2" string for creatures (omitted for non-creatures), keeping token usage tight.
- **Added: brief option for agent tools.** `get_collection` and `get_container` accept `brief: true` to omit oracle text (the largest field), cutting the size of large results significantly.
- **Added: deck folder support for agent tools.** `list_containers` now returns a `folders` array listing all deck folders and includes a `folder` field per deck. `create_container` accepts a `folder` parameter to file a new deck immediately. A new `set_deck_folder` tool moves decks in and out of folders by name, creating folders when missing.
- **Changed: agent responses are compact JSON instead of pretty-printed.** Indentation in large results now takes about a third of the tokens. This does not affect the data returned, only its formatting.

## 0.185.1

- **Added: agent collection tool now returns per-copy market prices.** The `get_collection` agent tool (used when Claude Code is connected) returns each owned card's market price in EUR and USD for its exact printing and finish, null when unknown. Use `sort: "price"` to list cards ranked by value per copy, highest first.

## 0.185.0

- **Added: Agent connections (desktop).** A new Settings section lets a Claude Code session on your computer work with the app through the open tab: search cards, read your collection, decks, wishlist and tradelist, and (if you allow changes) add cards, build lists and mark cards for trade. Off by default and local only: the connection never leaves your machine, and every agent write is one history entry you can undo. Deck edits by the agent are list-only: it never files or moves your physical copies.

## 0.184.0

- **Changed: every way cards come in now ends in one questionnaire.** Scanning into your collection, the tradelist, a deck, binder or box, importing a list, buying from the wishlist and opening a sealed product all walk the same steps in one sheet: which cards are already yours, where they live, and whether a copy moved. Each step shows "Step 2 of 3", Back keeps every answer, and nothing is written until the last one, so backing out of any step leaves your collection exactly as it was.
- **Changed: scanning into a deck asks "Are these yours?" once, per card.** Cards you don't own yet are a tick-list (ticked ones are added to your collection and filed; unticked ones just go on the list). Cards you already have get *Already mine*, *New copy* or *Not mine*. "Already mine" on a different printing than the one you own corrects your record and carries the filing along.
- **Changed: "Which copy to replace?" is part of the row.** When Update could swap out more than one version, the choice sits under the card instead of coming as a separate question afterwards; with one version it just says which copy goes.
- **Changed: the move question is asked once, before anything is written**, against your collection as it will be after the add. A card you just called a new copy is never mistaken for the one already in another deck, and a swap that moves a filing along is counted too.
- **Changed: one history entry per intake.** Trade flags, the collection rows and the deck slots from one scan or import land as one entry, and one undo takes it all back.

## 0.183.0

- **Fixed: scanning cards into a deck, binder or box no longer asks "did it move?" about a card you just called a new copy.** The scan filed the cards before it wrote them to your collection, so a card you had marked *Add* was counted against the copies you owned before the scan and came back as "you own no spare copy, did it move into this deck?". Answering yes then pulled the copy out of the other deck. The collection is written first now, so the question only comes up when the containers really would hold more copies than you own.
- **Fixed: "Where do these live?" no longer reappears underneath the move question.** After a scan, an import, a bought wishlist card or an opened booster, picking a container showed the "Where do these live?" sheet again while the app asked whether the card had moved, and a second tap on "Choose a deck" could file the pile twice. One question at a time now.
- **Fixed: a scanned card you say you don't own goes into the deck as a list line, not as your copy.** Leaving a card unticked in "Add to collection?" still filed it as if it were on your shelf, which raised a filing conflict at once and asked about it again on the next scan.
- **Fixed: Update now carries a card's filing along.** Swapping a copy you own for the scanned or imported printing left the deck holding the old copy, which resurfaced later as a filing conflict about a swap you had made on purpose. The deck now names the new copy.
- **Fixed: stepping back through a scan or import review keeps your answers.** Back and forward again used to reset every card to Skip (or Add) and make you answer the whole list over.
- **Fixed: pasting copied cards into another deck goes through the filing engine.** A copied slot that named one of your copies was written straight in, silently double-filing the card; it now caps at what you own and asks like "File away" does.
- **Fixed: moving a card between containers undoes in one step.** A filing that moved a card out of one place and into another landed as two or three history entries; it is one entry now.

## 0.182.6

- Internal: the sync engine and the row sanitizers behind device transfer and account sync now have a test suite (48 tests). These are the parts that historically needed four repair releases when they went wrong, so regressions there now fail before they ship. No visible changes.

## 0.182.5

- **Fixed: every popup sheet now behaves the same.** Twenty sheets across the app (favorite pickers, emblem picker, edit history, scan review steps, the trade tools and more) each rolled their own frame, and most had drifted: no protection against the tap that opened them landing on a button inside, missing screen-reader dialog markup, and a few that could be covered by the tab bar. They all go through the one shared sheet now, so the 400ms double-tap guard, Escape/back handling and proper dialog semantics apply everywhere.
- Internal: the three value charts (card price history, collection value, sealed value) now draw through one shared plot instead of three copies of it, the trade screen reads ownership from the shared index, and the Spoilers page stops re-scanning all 100k printings for what the search index already knows.

## 0.182.4

- Internal: every edit now pairs its database write with its sync staging through one helper, so a future edit path can't forget to sync. No visible changes.

## 0.182.3

- **Added: find the rest of a card's cycle from its card sheet.** Open Morphic Pool and a "See the other cards in this cycle" link sits under the rules text; tap it and the search shows the other four bond lands. Works for any card the Scryfall Tagger community has filed in a cycle (shocklands, Signets, Titans, ...), and cards in no cycle simply don't show the link.

## 0.182.2

- **Changed: the app you download shrank by a fifth, and installs got 400 KB lighter.** The trade screen, the card scanner and the deck analysis pages now load the moment you open them instead of riding along with every first load and every update (315 KB compressed now, down from 405). The deck analysis defaults file — 400 KB that only matters once you open an analysis — also stopped downloading on install; it arrives the first time you actually look at a deck's numbers and stays cached from then on. On the screens themselves nothing changed.

## 0.182.1

- **Added: a solo commander with a pairing ability offers a "Find a partner" button.** Tymna in your command zone used to mean hunting for Tana with the color identity filter hiding her. The Commander section now shows a button under a lone partner/Background/Doctor commander — "Find a partner", "Find a Background" and so on — that opens the search listing exactly the cards that can share the command zone, with a "Can partner with …" checkbox in place of the identity filter. Adding the second commander ends the special search on its own.
- **Added: choose-a-color commanders can actually choose.** The Prismatic Piper, Faceless One and Clara Oswald say "choose a color before the game begins", and until now the app had nowhere to say it. Their card in the command zone shows the five mana pips along its right edge; tap one and the pick becomes a badge on the card, sets the deck's color identity for search and legality, and colors the deck's pips in the deck list. Tap the badge to change your mind.

## 0.182.0

- **Fixed: a finished background data update no longer resets the screen you are on.** When card data or prices updated in the background, the whole view reloaded the moment it finished — and if you were mid-way through adding cards or editing a deck, your place went with it. The update now lands quietly: open screens pick up the new data on their own and a small toast says it arrived. Your edit stays exactly where you left it.
- **Added: you can see the background data update happening.** A silent card-data or price download used to give no sign it was running at all. There is now a slim progress strip under the header showing what is downloading and how far along it is.

## 0.181.3

- **Changed: editing a card does a fraction of the work it used to.** Changing a quantity, filing a card away or marking one for trade used to make every part of the screen re-read your whole collection for itself — the list, the header total, the price-change badges, the deck badges and the notification bell each ran their own pass, including two full matches of your collection against the card database. They now share one. On a big collection, edits and the moments after them feel noticeably snappier, especially on phones.

## 0.181.2

- **Changed: the app downloads a little less and the deck simulator got a real test suite.** The simulator engine moved into its own package and out of the main bundle, so first load and every update fetch ~20 KB less; the engine now loads on demand the first time you watch a game play out. Its correctness checks (mana payment, rituals, card credit, flow, behaviors) now run as a proper test suite on every change. Nothing about the numbers changed.

## 0.181.1

- Internal housekeeping in the project's planning notes. Nothing in the app changed.

## 0.181.0

- **Fixed: gods and walls attacked when they should not.** A Theros god swung for its full power even below its devotion threshold, so an Erebos hit for five off an empty board. It now checks your devotion each combat, the same count Gray Merchant drains by, and stays home until you are devout enough. Creatures with defender no longer attack at all. Both inflated damage curves, and the floor promises the opposite direction.

## 0.180.0

- **Fixed: the card database read some mana too generously.** The simulator's promise is a floor: when it errs, it errs low. The color review found the places it erred high instead, and this build fixes the biggest batch. Mana priced in something other than mana no longer reads as a free repeating source: Ashnod's Altar wants a creature, Springleaf Drum wants an untapped one, Skirge Familiar wants your cards. A sacrifice without a tap cost (Blood Pet, the Spirit Guides, Lion's Eye Diamond) is one mana once, not one mana forever. Spells with a sacrifice attached (Deadly Dispute, Village Rites, Culling the Weak) stop reading as free draws and free rituals. "Activate only if" abilities (Mox Opal, Temple of the False God), loyalty abilities, Saga chapters, back faces and reminder text (Chandra, The Aetherspark, firebending) no longer count as the card's own tap. And the Diamonds, the Borderposts and Coldsteel Heart finally enter tapped, including when you wrote their mana rule yourself. Around 250 cards read lower and closer to how they play; "you control a Swamp" duals and Horizon Canopy-style life costs still count, because in the decks that play them they always could.

## 0.179.0

- **Expanded: EDH card simulator defaults now cover the top 500 cards per color.** In 0.173.0, the top 1000 cards received rules; in 0.178.0, the top 1000 commanders did. This build reviews the top 500 cards of each color, multicolor and colorless (3,500 cards total, 1,801 rules total). More Treasures and Clues auto-crack, more lands tutor, more creatures grant evasion on their own. The simulator has less goldfish left to do.

## 0.178.0

- **Added: defaults for the 1000 most-played commanders.** EDHREC's top 1000 commanders were read one by one, the way the top 1000 cards were in 0.173.0. 522 of them now play a rule out of the box: Krenko taps for Goblins, Kaalia puts an Angel, Demon or Dragon onto the battlefield when she attacks, Y'shtola drains off big noncreature spells. Most are partial and leave out what the simulator cannot do yet. The rest show under *Waits on the simulator* with what they need, such as abilities from the command zone. Your own rule for a card always wins.
- **Fixed: restricted mana paid for anything.** Mana the card says can only be spent on some spells (Ancient Ziggurat on creatures, Cormela on instants and sorceries, Giada on Angels, Eldrazi Temple on colorless Eldrazi) paid for every spell unless you wrote the card's mana rule yourself. It now pays only for the spells it names. Mana for abilities only, or for something the simulator cannot tell apart (spells from your graveyard, the chosen type), pays for no spell. Jeweled Lotus pays for your commander. Decks with these cards read a little lower, and closer to how they play.

## 0.177.0

- **Added: X = your devotion.** A rule's number can be your devotion to one or more colors: the mana symbols of those colors in the costs of your permanents, the card itself included once it is out. A hybrid symbol counts once even toward two colors, and {G/P} counts toward green. Gray Merchant of Asphodel now drains for your devotion to black, and Karametra's Acolyte taps for your devotion to green. For Nykthos, write its {2},{T} ability with devotion to the color your deck leans on.
- **Added: count different names.** *Your permanents matching* has a *Count different names* box, so seven Forests count as one. Field of the Dead now makes its Zombies once seven lands with different names are out, and The Necrobloom makes a Zombie instead of a Plant from then on.

## 0.176.0

- **Added: dredge.** Whenever you would draw a card, the simulator may dredge instead: mill that many and return the card from your graveyard to your hand. A printed Dredge (Golgari Grave-Troll, Stinkweed Imp, Life from the Loam) is read off the card with nothing to write. It dredges a spell back whenever it can, and a land only when your hand has none. The game trace says what came back and what it milled, and the card's rule page counts how often it dredges.
- **Added: "While it is in your graveyard" rules.** A new kind of rule for a card sitting in your graveyard. Its one step is *Dredge X*, for a card that has no printed Dredge or to change the number.
- **Added: cards in your graveyard can gain dredge.** *While it is on the battlefield* has a new step, *Cards in your graveyard have dredge X*, with a search for which cards. The Necrobloom ships with it (lands, dredge 2) and its Plant on landfall.
- **Changed: milled cards count as seen.** The cards-seen line now includes cards milled or moved from your library to your graveyard, credited to the card that did it. Self-mill and dredge decks read higher than before.

## 0.175.0

- **Added: tokens by name.** A rule's *Create X tokens* step has *Find a token by name*: search the card database for any token, or tap one of the tokens the card itself makes. Mole Man, Moloid Master makes Moloids, Overlord of the Hauntwoods makes Everywhere. The token is built from its real card, so Everywhere is a land that taps for any color from the turn after it arrives, and a Moloid is a 1/1 Minion that attacks and wakes "enters" rules.
- **Added: cards in a zone can be cast.** *While it is on the battlefield* has a new step, *Cards in a zone can be cast*: pick the zone, a search for which cards (`is:permanent -t:land`), and how. Retrace (its cost plus a land card from your hand), flashback, escape, or a plain cast, from your graveyard or off the top of your library. The simulator looks there for spells as well as in your hand, and stops the moment the card leaves. Six gives nonland permanents in your graveyard retrace; Future Sight casts off the top.
- **Changed: Six, Mole Man and Overlord of the Hauntwoods model themselves.** Six mills three on attack and grants retrace, Mole Man plays lands from your graveyard and makes a Moloid on landfall, and Overlord makes an Everywhere when it enters and attacks.
- **Changed: a land in your graveyard is played before one in hand** when a card lets you (Mole Man, Ramunap Excavator), unless the one in hand is the untapped land this turn needs or the color you're stuck on. The land you keep is next turn's drop, or the one retrace discards.
- **Fixed: a card that exiles itself at upkeep kept its rule only once.** A commander recast after exiling itself never fired its upkeep rule again, and with other upkeep rules out, one of those could stop firing instead.

## 0.174.2

- **Fixed: rules now sync between your devices.** Since rules arrived in 0.158.0, a rule written on one device never reached your others: the server cut each rule's id short, and the other device filed what it pulled as a second, stale copy. Your rules now travel between devices like the rest of your decks. Where both devices edited the same card, the most recent edit wins.
- **Fixed: "Use this" on a built-in rule brought back an old rule of yours.** Choosing the rule that ships with the app (or writing one identical to it) deleted your version, and one of those stale copies took its place. Aftermath Analyst snapped back to a days-old reading while the popup said it was back to the default. The stale copies are cleared when the app starts.

## 0.174.1

- **Fixed: edited rules snapping back.** With sync on and the app open on two devices, a rule you had written on one device could return to its old version a couple of seconds after you saved an edit on the other, even though the popup had shown the new numbers. It happened when the other device's clock ran ahead, since sync keeps whichever copy has the later time on it. An edit now always counts as newer than the rule it replaces.
- **Fixed: the "saved" popup stuck on "Dealing the games again".** Saving a rule while the previous change was still dealing its first games left the popup with nothing to compare against, and it waited forever. It now says so and closes on its own.

## 0.174.0

- **Added: three new moments for a rule.** *At each of your end steps* (the turn it lands too), *When another creature of yours dies* and *When you sacrifice another permanent*. Nothing across the table kills anything, so a creature dies when you sacrifice it; the sacrifice rule also sees Treasures you crack for mana, Clues, fetchlands and the lands Lotus Field eats. Blood Artist drains, Pitiless Plunderer makes Treasures, Mayhem Devil pings.
- **Added: abilities you pay for.** *An ability you pay for* takes a price: mana, tapping the card, sacrificing it, sacrificing other permanents, discarding or paying life. The simulator uses abilities after the turn's spells, with mana nothing in hand wanted, then tries casting again. Card draw goes first. It won't cash in a mana source while you hold a spell, sacrifices only tokens or cards that do something when they die (and only when something pays for it), and pays life down to a quarter of your starting life. Clue tokens now crack for a card and Food is eaten.
- **Added: "Only if" and "Once each turn".** A rule can wait for a condition, like threshold (7 cards in your graveyard) or metalcraft (3 artifacts), and draw engines like Welcoming Vampire can fire just once a turn. Mana abilities take a condition too: Mox Opal taps only with metalcraft, Temple of the False God only with five lands.
- **Added: choose what a move takes.** A move step can take the card with the greatest mana value (the creature a Reanimate wants) or the least useful one (a token before your best creature) instead of a random match.
- **Added: a life total.** *Gain X life* and *Lose X life* steps and a *your life* amount. Only your own rules move it; it matters for abilities that cost life.
- **Changed: 31 more popular cards model themselves, and 18 more do more.** Mind Stone, Commander's Sphere and Hedron Archive draw once your hand runs dry, the aristocrats (Blood Artist, Zulaport Cutthroat, Viscera Seer, Phyrexian Altar) work together, Tireless Tracker cracks its Clues, and lands like Castle Locthwain, Geier Reach Sanitarium and War Room use their abilities.
- **Fixed:** a modal double-faced card played as its land no longer runs the spell side's rule. A Bala Ged Recovery written to draw would draw every time you played it as a land.

## 0.173.1

- **Fixed: summoning sickness is one rule now.** Any creature without haste taps for mana from the turn after it arrives, however it got there. Dryad Arbor used to tap the turn you played it; it waits like Llanowar Elves now. And the reverse: a Sol Ring or any rock that enters untapped taps the turn it lands, so turn-one Sol Ring pays for a two-drop.
- **Added: give a card keywords.** The keyword step offers haste, vigilance and double strike, for your creatures or for *this card* only. A vigilant dork still attacks on a turn it tapped for mana, double strike counts its power twice, and a hasty dork taps the turn it lands. The others don't matter in a goldfish, where nothing blocks.
- **Added: mana that only pays for some spells.** An *It taps for mana* rule takes a search, e.g. `t:creature` for Beastcaller Savant or `t:instant or t:sorcery`, and its mana only pays for spells that match.
- **Fixed: fewer cards pretend to be land ramp.** Only a search of your own library for a land, on a spell or on a permanent's own arrival, reads as ramp now. Desert Warfare, Path to Exile, Burgeoning, Sakura-Tribe Elder and about 300 others no longer fetch a land when cast, and Lotus Cobra and Nissa, Resurgent Animist no longer tap for mana like dorks. The card data updates with this release.

## 0.173.0

- **Added: the most-played Commander cards model themselves.** EDHREC's top 1000 cards were read one by one, and 219 of them now come with a rule the simulator plays on its own: Cultivate fetches its two basics, Mana Vault gives its three mana once instead of every turn, Beast Whisperer draws, Gaea's Cradle counts your creatures. Your own rule always wins. On the Model tab these sit under *Written for you* with a *default* chip, the editor opens on the default, and *Back to the default* undoes your changes. The defaults err low: where a card does more than a rule can say, the rest is left out.
- **Changed: fewer cards to check.** Cards that were read and found to need something the simulator can't do yet (Rhystic Study needs opponents casting spells) leave *Write these first* and show under *Waits on the simulator* with what they need.
- **Fixed:** search had no `pow` or `tou`, so `pow>=3` searched card names. Both work now, and three pre-written rules that used them (Elemental Bond, Garruk's Packleader, Garruk's Uprising) fire for the first time.

## 0.172.1

- **Fixed: trades that didn't stick.** Since 0.158.0, a trade where you gave away a card filed in a deck or binder showed "Trade complete" but changed nothing: the cards stayed in your collection and the trade never reached your history. Those trades now save. If writing a trade ever fails again, the app says so and offers Retry instead of celebrating. A trade lost to this bug wasn't recorded anywhere on your device, so it has to be entered again by hand.

## 0.172.0

- **Added: rules you don't have to write.** About 50 well-known cards the card database can't read now come with a rule already written for them: Craterhoof Behemoth, Ashaya, Everflowing Chalice, Rampaging Baloths, Beast Whisperer, Guardian Project, Primeval Titan, Grave Titan, the enchantresses, Reliquary Tower and more. Open one on the Model tab and *Written for this card* offers it; *Use this*, then save. In the list, such a card shows the rule under its name, and one that would fold away under *Right as nothing* is listed under *Ready to use* instead (which also holds rules from your other decks). They are written to err low: Welcoming Vampire's "once each turn" and similar clauses were left out rather than guessed.
- **Added: starting points.** A card nobody has written a rule for gets up to three from what Scryfall's tags say it does: *Landfall: draw a card*, *Casting an instant or sorcery draws*, *Each upkeep: create a token*, *Your creatures get +1/+1* and so on. The trigger is the part the tags know; the number is a guess, so check it against the card before you save.
- **Fixed:** a rule with only a *Cast it another way* option and no triggers was thrown away on save.

## 0.171.0

- **Added: card rules can describe what a card becomes, not only what it does.** The Model tab's card editor has new kinds of rule and step:
  - *Create X tokens*: Treasure, Food, Clue, Beast 4/4, Soldier 1/1, Zombie 2/2, or one you describe (power, toughness, types, haste). Tokens count as creatures, wake "enters" rules and attack. Rampaging Baloths is one line now.
  - *Put X counters on it*, +1/+1 or charge, and a new amount, *the counters on it*.
  - *Creatures get +X/+X* and *gain haste*, until end of turn on a trigger (Craterhoof Behemoth), or for as long as the card is out.
  - *While it is on the battlefield*: an anthem, an added card type (Ashaya makes your creatures Forest lands, so they count as lands, trigger landfall and tap for {G}), extra mana when a creature taps for mana (Badgermole Cub), land drops from your graveyard or the top of your library (Ramunap Excavator, Courser of Kruphix), and no maximum hand size (Reliquary Tower).
  - *It taps for mana*: a mana ability you write yourself, with an amount that can count its own charge counters or your creatures. Everflowing Chalice cast for four taps for two.
  - A new amount, *your permanents matching*, with its own search (Distant Melody).
  - *Cast it another way*: kicker and multikicker (paid whenever the mana is there, with *the times it was kicked* as an amount), flashback, retrace, escape, mayhem and suspend.
- **Changed: the simulator plays more of the rules.** It discards down to seven cards at end of turn, casts your commander again after it leaves the battlefield with two more mana of tax each time, lets creatures with haste attack the turn they arrive, and a creature that tapped for mana to pay for your turn no longer also attacks. Draw-heavy decks read a little lower on hand size as a result.
- **Fixed:** the search box of a "when you cast" or "when another permanent enters" rule was drawn as a huge oval.

## 0.170.0

- **Added: does the spend order matter?** The Model tab now plays your deck under all four spend orders (ramp first, draw first, creatures first, cheapest first) over the same 2,000 shuffles and puts them in one table: commander on time, mana on turn 6, mana spent on turn 6 and cards seen by then. The best in each column is green when the gap is more than luck, and one line says which number the order moves most, or that it barely moves anything. Tap an order to play the deck that way.

## 0.169.0

- **Added: rules travel between your decks.** A card you already wrote a rule for in another deck now offers that rule when you open it on the Model tab, with the deck it came from. *Use this* copies it into the editor; save to keep it. The other deck's rule stays as it is. In the list, such a card says which deck has a rule and what it does, and one that would otherwise fold away under *Right as nothing* gets its own section, *Written in your other decks*, so it doesn't hide. Several decks with the same rule show as one offer.

## 0.168.0

- **Added: saving a rule shows what it did.** Writing what a card does used to send you back to the list with no sign anything changed. Now a panel at the bottom says, before and after: how many cards the card draws or how much mana it makes per game, and whichever deck numbers moved (commander on time, mana on turn 6, cards seen and screw or flood by turn 6). Both runs deal the same shuffles, so the difference is the rule and not luck. *Undo* puts the old rule back. A quick look over 2,000 games comes first, the full 20,000 right after.
- **Added: how often it fires.** The card editor now lists each saved trigger with the share of games it fired in, and how many times a game when it is more than once. A trigger that never fired says *never*, in amber.
- **Added: watch it in a game.** A button in the card editor deals a game the card actually shows up in and shows only its lines. Untick the box to see the whole game with its lines highlighted.
- **Changed: every result arrives faster.** The simulator answers from its first 2,000 games before finishing the rest, so flipping play and draw or changing the play style updates in a fraction of the time.

## 0.167.0

- **Changed: the Model tab tells you where to start.** It used to list every card that does nothing in one alphabetical run, so the draw engine worth writing sat between a Murder and a vanilla 3/3. Now it opens on *Write these first*: every card doing nothing yet that Scryfall's tags call draw, ramp, a tutor or an engine (card advantage, recursion, repeatable tokens), each with a chip saying which. Your commander leads, then draw and ramp (what Flow and Mana measure), then tutors and engines, cheapest first. Everything else that does nothing, which is right for removal and plain creatures, folds away under *Right as nothing*, and *From the card's text* folds too.
- **Changed: "to check" counts that list.** The chip at the top, the Model verdict and the Overview's Model row now count every card in *Write these first*, not only draw cards.

## 0.166.0

- **Added: the cards doing nothing are in Who does the work.** The list used to show only cards the simulator could measure, so a draw engine it can't read yet (a Korvold, a card that draws off a trigger) was simply missing, and the chart above quietly came out low. Now every card the database calls draw or ramp that plays out as nothing in the simulator is listed at 0, in amber, under the cards that did the work: draw cards under *Cards*, ramp under *Mana*. Your commander counts too. Tap one to go straight to its editor on the Model tab. The row on the Flow tab says how many there are.
- **Fixed: writing what a draw card does now takes it off the "to check" count.** The Model chip kept counting a draw card as doing nothing even after you had written a rule for it.

## 0.165.0

- **Added: Screw and flood, at the top of the Flow tab.** The mana chart is an average, and an average of 4.7 mana on turn six hides the game stuck on three lands and the one drowning on eight. Now every simulated turn is sorted: *screwed* (two or more mana behind the turn number, holding a spell you can't afford), *flooded* (two or more mana left over and nothing in hand to spend it on) or neither. The headline says how often you are screwed or flooded at least once by turn six, how many turns you cast nothing, and how much mana goes unspent. A table gives each turn, with how often you are on curve for mana.
- **Added: how much mana, not just how much on average.** Pick a turn and see the odds of having at least 1, 2, 3... mana on it: "at least 6 mana on turn 6 in 33% of games, 4 or less in 39%".
- **Changed: the Overview's Flow row reads the same numbers.** It warns when you are screwed or flooded by turn six in more than three games of ten, instead of only looking at the third land drop.

## 0.164.0

- **Changed: one answer to "can I cast it on time".** The Mana tab used to give a card three numbers from two different calculations: an exact colored-source check ("2 red sources short"), the share of sources in play, and the simulated On curve odds. They disagreed whenever a card was short on mana rather than on color. Now *Cast on time* leads the tab with one table: your commander, then every cost that misses 90% on its own turn, and a *Held back by* column saying why. *Total mana* means more lands or ramp, and a dual will not help. *A color* (say, *red sources*) means more of that color. *Taplands* means the land you played that turn came down tapped. Pick any card under the table for its odds turn by turn and the full breakdown.
- **Changed: Colored sources is now just the sources.** Printed per color, and what was actually on the battlefield, with no verdict of its own. *Fixes from your collection* only shows up when color is what the simulation says is holding a cost back.
- **Changed: the Overview's Mana row says why.** "Worst Behemoth Sledge at 21% on turn 3, held back by white sources", and the next step follows the reason instead of always suggesting lands.

## 0.163.0

- **Added: an Overview tab, and Deck analysis opens on it.** One row each for Mana, Flow and Model: how it looks, in a sentence, and what to do about it. *Mana* says whether your commander and the rest of your costs come down on time and whether the land count fits the curve. *Flow* says whether the deck stumbles on land drops, leaves mana unspent or runs out of cards by turn six. *Model* says how many of your cards the simulator actually plays out, and how many draw cards it is reading as blanks. Tap a row for the tab with the charts behind it.
- **Changed: less small print.** Each section now keeps the one caveat that changes how you read its number, and the rest sits behind "How this is worked out". The Mana tab has about a third of the words it had. "What each card is worth" is now *Who does the work* (it was never about price), and cards the simulator can't play out are now said to "do nothing" instead of "resolving as a blank". In Card behavior the lists are *Yours*, *Does nothing yet* and *From the card's text*.

## 0.162.0

- **Changed: Deck stats is now Deck analysis, a page of its own.** It was one long sheet over the deck page; it now has three tabs. *Mana* holds the curve, land count, taplands, colored sources, fixes from your collection and On curve. *Flow* holds how the game unfolds, what each card is worth, the goldfish trace, the opening hand and draw odds. *Model* holds card behavior and the play style, which used to be a sheet inside the sheet. The tab you are on is kept in the address, so back and reload return you to it. Open it from the stats line under the legality panel, or from the deck's menu.
- **Changed: one bar above the tabs that every number follows.** It stays on screen while you scroll and holds the one play/draw switch (there used to be three, and the colored-source report was always on the play whatever they said), a chip naming the play style, and a chip saying how many of your cards the simulator plays out and how many are worth checking. Either chip takes you to the Model tab.
- **Fixed: the simulator mulligans on your keep rule.** The Opening hand panel lets you say what a keepable seven is ("keep 2 to 5 lands", or any search you like), but the simulator always kept two to five lands regardless, so changing the rule moved that panel and nothing else. Now every simulated number uses the same rule. It is remembered per deck on this device.
- **Fixed: the small print under On curve** said rituals and triggered effects resolve as nothing. Rituals have worked since 0.159.3 and triggers can be written under Card behavior. It now says what actually happens.

## 0.161.0

- **Added: the colored-source panel now shows what was actually on the battlefield.** The counts at the top of it assume every copy in your deck is in play at once, which is why five paragraphs of small print under them explain the ways that is not true. A new block under the chips counts the sources the simulation really had, per color, on the turn you pick. A deck with 19 Forests, 20 utility lands and a Yavimaya is told it has 40 green sources, and told two rows later that 2.3 of its 4.0 sources make green on turn four. Both numbers are true and the second is the one you play with.
- A fetchland counts as whatever it went and got, a Yavimaya or a Chromatic Lantern only widens your lands once it is in play, and a filter land makes nothing on its own. None of the assumptions the printed count has to make apply here.
- Expect the early turns to read high and settle. The simulation plays the land that most widens your colors first, so turn one is your best land far more often than the decklist suggests, and the turns after drift back toward what the deck holds.
- **Added: a fourth tile on the deck stats sheet**, saying how many of your cards the model plays out rather than resolving as nothing. Now that simulated numbers are starting to answer questions the flat counts used to, how much of the deck we can read is worth knowing before you read the rest of the sheet.
- **Changed: the Card behavior line now leads with unread draw spells.** It used to lead with "N resolve as nothing", which counts every removal spell you own and is the model being right about them. The number worth a tap is the one costing you something: cards the database calls draw spells whose draw we cannot read.

## 0.160.0

- **Added: the goldfish trace shows the board, in card images.** "Watch one game play out" now pins a battlefield above the turn-by-turn text: permanents on the top row, lands on the bottom, and copies of the same card stacked into one pile with a count on it. Scrolling the turns is what advances it: read down and the board plays forward with you. Buttons under it open your hand, graveyard and exile for the same turn. Every line of text that was there before is still there.
- **Added: play style, on the Card behavior screen.** Three dropdowns saying how the simulator plays your deck, because the one hard-coded policy was right for one kind of deck and wrong for the two next to it. *Spend the turn*: ramp first (what it always did), card draw first, creatures first, or cheapest first so the turn fits in as many spells as it can. *Combat*: only creatures whose rule fires on attack (what it always did), everything attacks, or nobody does. *Interaction*: cast instants on sight, or hold them up and leave the mana untapped. It is remembered per deck on this device, and every number in the stats sheet moves with it.
- **Added: damage.** A third trajectory chart, shown for any deck that deals some, counting what an opponent would have taken by each turn, with combat damage and everything else kept apart, because a deck whose combat line is flat under a rising total wins in a different way from one where it is not. Nothing blocks and nobody gains life, so it is a ceiling rather than a clock, and the line under the chart says so.
- **Added: a "Deal X damage" step in the card behavior editor**, so a burn spell can be written out by hand like everything else. It is the only step with nothing on your side of the table to show for it, which is why it needed one.

## 0.159.4

- **Fixed: cards that put a land into play are no longer read as an Exploration.** Arboreal Grazer, Burgeoning, Sakura-Tribe Scout and about 130 others carried a tag broad enough to cover both, so the simulator handed each of them an extra land drop every turn for the rest of the game. The card database now wants the card to actually say "on each of your turns", and reads the rest as the one-shot ramp they are. Azusa correctly grants two drops rather than one.
- **Changed: every effect the simulator gives a card is now listed in the card behavior editor.** Extra land drops had no line at all, so an Arboreal Grazer sat there saying "do nothing" while the sequencer was playing it as an Exploration. What a land, a rock or a mana creature taps for is listed too, so a Lotus Cobra no longer reads as a blank.
- **Changed: writing your own rule now replaces every derived reading, not some of them.** Land ramp and fetchlands already worked this way; rituals and extra land drops did not, so a card you wrote out by hand kept doing the thing we read off it as well. Writing a rule is now how you say a card does not do something. What a card *is* still stays: a land makes its mana whatever you write on it.
- **Added: a move onto the battlefield can arrive untapped.** Every such step used to arrive tapped with no way to say otherwise. A Sakura-Tribe Scout's land now pays for something the turn it lands, and the rule reads back saying which it is.
- **Added: an "Add X mana" step can name its colors.** One color for a Dark Ritual, a couple for a Burnt Offering, or all of them for a Lotus Cobra, plus an "all of it the same color" tick for the Lotus Field case. Leaving it alone is any color, same as before.

## 0.159.3

- **Added: rituals put mana in your mana pool, and the simulator spends it.** Dark Ritual, Pyretic Ritual, Seething Song and everything else the card database reads as burst mana used to resolve as a blank. The mana is now real: it lands in your pool the turn you cast it, the rest of the turn can spend it, and it is gone at the end of the turn whether you used it or not.
- The sequencer only casts one when something else in hand is waiting on it, and not to gain a single land drop. A ritual chain into a turn-one payoff does happen; twelve rituals burned on the two-drop you would have cast next turn anyway does not.
- "Of the games where you held this card, how often could you pay for it" now counts the rituals in your hand too, so the on-curve table and the trajectory charts read the same hand.
- **Added: an "Add X mana" step for card behavior.** For the mana that evaporates, like a landfall trigger. The Treasure step is still there for the mana that waits.
- Dark Ritual and friends show up in the card behavior editor as read from the card instead of "do nothing".

## 0.159.2

- **Changed: "What each card is worth" now scores one copy, not the pile.** Twenty basics stacked into one number buried everything else in the list, which only told you that you run twenty basics. Every row is now what a single copy is worth, so a Forest is judged against a Sol Ring instead of outnumbering it. Rows with more than one copy still show what all of them come to.
- Values show two decimals, because per-copy numbers bunch up and at one decimal half the list looked like ties in an order nothing explained.

## 0.159.1

- **Added: what each card in your deck is actually worth.** A new line under the trajectory charts splits both curves up by the card that made them: which of your cards put that mana online, and which of them found you those cards. Sol Ring, your ramp spells and every land get a mana number; your draw spells and any engine you have written out get a cards number.
- A land another card went and got belongs to the card that got it, so a Cultivate is worth the two turns of Forest it bought you rather than nothing at all, and ramp you cast early is worth more than the same spell cast late.
- Cards a trigger drew go to the permanent that triggered. Cast an Opt with an Archmage Emeritus out and each of them is credited the card it drew.
- The numbers are what happened, not what you would lose by cutting the card. Those are different whenever two cards work together, and only the first kind adds up: every row is a slice of the line on the chart above it.
- Decks with a lot of basics also show what one copy is worth, so a Forest can be compared with a Sol Ring rather than just outnumbering it.

## 0.159.0

- **Added: two triggers that watch the rest of the game.** "When another permanent enters" and "when you cast another spell", both on a permanent sitting on the battlefield, and both narrowed by the same search syntax the card search uses. `t:land` is landfall, `t:instant or t:sorcery` is magecraft, `t:creature` is a Beast Whisperer. Leave the box blank and anything wakes the rule.
- **Added: most deck engines are now writable.** Every trigger before this one fired on something happening to the card holding the rule. These fire on something happening to a card that is not it, which is what an engine is: a permanent that draws, ramps, mills or makes Treasure every time it sees what it is waiting for. The trajectory curves counted all of that as a blank before.
- A cast trigger fires before the spell it saw resolves, so an Archmage Emeritus draws off a Windfall before the Windfall empties your hand, and a Storm-Kiln Artist's Treasure is mana you can spend that same turn. Lands are played rather than cast, so they never wake one.
- A permanent arriving wakes the watchers however it got there: played, cast, fetched off a crack, found by land ramp, flickered, or dragged out of the graveyard. A card never wakes itself, and neither does a second copy of it.
- Triggers chain two deep and stop, so a landfall rule that puts a land onto the battlefield ramps twice rather than forever.

## 0.158.8

- **Added: the simulator tracks the permanents you control, not just the ones that make mana.** For nine phases the battlefield was a list of lands and rocks, which is why "sacrifice a creature" quietly found a land and a reanimated creature arrived nowhere at all. Every permanent is on it now.
- **Added: two amounts that needed it.** "X = your creatures" and "X = the greatest power among creatures you control", which is the second half of the Disciple of Freyalise this whole feature started from. Power is the printed number, so nothing counts a counter that was never put on.
- **Added: "when it attacks" and "when it dies".** There is a combat step now, and it is a small one on purpose: nobody blocks, nothing dies in combat, no damage is counted and there is no life total anywhere. What it is for is the trigger, which on an Edric or a Toski is a real draw engine the curves were reading as a blank. Nothing attacks the turn it arrives.
- **Added: flicker.** Take permanents off the battlefield and put them straight back, and everything they do on the way in happens again. What it costs is what they were already doing: the mana comes back tapped and a creature is summoning sick again.
- **Changed: the trigger picker is a dropdown.** Three fitted across a phone and five is sixty pixels apiece, which spells "When it e".
- **Fixed: a permanent somebody sacrificed stops doing what it did every upkeep.** Until now only a card could take itself off the battlefield, so nothing could reach a Phyrexian Arena but the Arena.
- **Fixed: the two zone pickers on a move step wrap instead of truncating.** "From Battlefiel" is not a zone.

## 0.158.7

- **Added: "when played" is now two triggers, "when played" and "when it enters".** They are the same moment for most cards and two different ones for the cards that matter. A creature reanimated out of the graveyard was never cast, so it fires only the second; a permanent you cast from your hand fires both, in that order. Sorceries and instants are only offered the first, because they never enter anything.
- **Fixed: a rule written on a fetchland fires.** It never did. The land-drop path resolved the land the fetch *found* and never the fetch itself, so a behavior authored on a Flooded Strand was a rule you could write, save and never once see happen. Like land ramp, an authored rule replaces the search rather than adding to it, and the editor now says so before you write one.
- **Fixed: a fetchland put onto the battlefield any other way cracks for a land.** Reanimate one and the simulator used to read it as a land that taps for every colour it could have gone and got. It sacrifices itself and finds a real land now, and one with nothing left to find is worth what it is: nothing.
- **Changed: the card database's fetchland reading shows up in the behavior editor.** A Fabled Passage used to sit in the list under "do nothing" while the simulator cracked it every game, the same gap land ramp had before v0.158.4.

## 0.158.6

- **Changed: the twenty-card ceiling on a behavior step is gone.** It used to cap every amount the rule computed, which meant "draw half your library" in a 99-card deck came out as twenty cards, and a deck with a Peer Into the Abyss in it got the curve of a deck without one. Nothing is capped now. A step stops when the zone it is working on runs out, which is the only limit the game has either.
- **Added: dividing rounds two ways.** `÷` rounds down and `÷↑` rounds up, because the cards print both. Peer Into the Abyss is one, Fire Covenant is the other.
- **Changed: the operator sits beside the amount instead of under it**, as a symbol rather than a word, and blank until you pick one. Amount labels are the short forms now ("X = your graveyard") so all three controls fit on one line; the sentence the rule is written out as still says it in full.
- **Added: the card behavior editor shows the card.** Writing a rule means reading the card, and reading it off a name alone was a memory test.
- The `[X]` placeholder inside a move step's criteria is still capped, at 20. That one is compiled once per value of X before the game starts, so the range has to stay short, and the editor now says so.

## 0.158.5

- **Added: "the previous X".** Windfall, Scapeshift, Dark Deal and the rest all say "do something to X cards, then do something else to that many", and until now the second X was read fresh: discard your hand, then draw for a hand that is already in the graveyard, so you drew nothing. A step can now read the number the step before it reached.
- It is the number that step *actually* reached, not the number it asked for. A search that finds nothing hands on nothing, and the first step of a rule has nothing before it, so it reads zero.
- **Added: arithmetic on any amount.** Pick plus, minus, times or divided by, and a number. Dark Deal is "discard your hand, then draw the previous X minus 1". Peer Into the Abyss is "draw cards in your library divided by 2". Dividing rounds down, the way the cards print it.
- **Added: "cards in your library" as an amount**, since half of it is the thing several cards want.
- The adjustment runs on the real number before the twenty-card ceiling, so half a 99-card library is 49 and then capped, not half of the cap.

## 0.158.4

- **Fixed: ramp spells ramped twice once you wrote a rule for them.** Harrow, Into the North, Nature's Lore, Three Visits and the rest are read as land ramp off the card's mana data, not off its oracle text. The card behavior screen only ever showed the oracle-text half, so it filed them under "nothing read yet" and said they do nothing, while the simulator was quietly fetching a land off them. Write your own rule and both fired: the database's guess first, then yours.
- **Those cards now say what the database already reads**, in the same voice as everything else: "put 1 land from your library onto the battlefield, tapped". They sit under "read from the card" where they belong.
- **Your rules replace that reading rather than adding to it**, the same as they always have for draw and discard, and the editor says so on the card. What the card *is* still stays: a land makes its mana, a rock taps for it, an extra land drop is still an extra land drop.
- Worth writing one anyway: the database records how many lands a ramp spell finds but never *which*, so the simulator takes whatever best fixes your colours. That is how Into the North ends up fetching an Urza's Saga. A rule with `t:snow t:land` on it fetches what the card actually fetches.
- **Fixed: a move step with criteria took the topmost match in your library instead of a random one.** The copy that left was always the copy you would have drawn soonest, which quietly starved every later draw. About 6% of a ramp deck's mana by turn six.

## 0.158.3

- **Top of library and bottom of library are zones now.** A tutor that puts the card on top rather than in your hand, an effect that stacks your graveyard back onto the deck, a card sent to the bottom: all of it is the same move step with a different destination.
- **A card can talk about itself.** The new "Put this card into a zone" step is the card naming where it ends up: exile itself on resolution instead of going to the graveyard, or shuffle back into the library the way Green Sun's Zenith does. On a permanent it also takes the card off the battlefield, so anything it was doing there stops.
- **Into the library on its own means a random spot.** That is what shuffling a card back in comes to, and it is the honest answer: a card put back is neither your next draw nor gone forever. Top and bottom go exactly where they say.
- **Several cards sent to the top or the bottom arrive in a random order.** Nothing decided which of them went first, so nothing here pretends otherwise.
- Fixed: moving a card back into the library used to lose it in any deck without a fetchland, because there was nowhere in the simulator's library to put it. It goes back in now.

## 0.158.2

- **Card behavior criteria can read X.** Write `[X]` anywhere a number goes and a dropdown appears asking what it is worth: the mana you spent on X, the cards in your hand, the lands you control, the turn number. So `t:creature mv<=[X]` returns the creatures your X actually reached. `[X-1]` and `[X+2]` work as well, and nothing goes below zero.
- **Square brackets because the card search has no use for them.** Everything else in the box is still ordinary search syntax, matched against your deck. The editor now reports a range as you type, `matches 1 to 9 of 11 cards in this deck, depending on X`, so you can see the query is sensible at both ends.
- **The simulator pays for X now.** It used to read a Fireball as a one-mana spell and leave the rest of the turn unspent, which is part of why the "mana available" and "mana spent" lines sat so far apart. X spells are cast last in the turn and take whatever is left over, so casting one never costs you a cheaper spell.
- **An X spell with no spare mana is held rather than cast.** Spending a Fireball for zero uses the card up and buys nothing. It waits for a turn with mana to put into it, which is what you would do.
- "The mana you spent on X" is only offered on a "when played" rule of a card whose cost actually has an X in it. An upkeep three turns later is not the moment the mana went in, and a dropdown that can only ever say zero is worse than one that is not there.

## 0.158.1

- **Card behavior can move cards between zones.** One new step, and it covers a lot of cards: tutoring is library to hand, ramp is library to battlefield, regrowth is graveyard to hand, a bounce is battlefield to hand, and "put it back" is hand to library. Pick the two zones and how many, and the simulator plays it out.
- **Which cards it finds is a card-search query.** Leave it blank for any card, or write `t:basic`, `t:creature mv<=3`, `o:"draw a card"` — the same syntax the search bar takes, matched against the cards in this deck. The editor says how many it matches as you type, so a typo is a number that drops to zero rather than a rule that quietly does nothing.
- **"All that match" is a count.** Return every land in your graveyard without guessing how many are down there.
- **The simulator keeps a graveyard.** It had no use for one until a rule could go looking in it. Milling, discarding, a cracked fetch, a Lotus Field's own entry cost and every spell that is not a permanent all put a card there now, so what a rule finds in the yard is what should be in it.
- Two honest limits, both said in the editor. The battlefield only holds your mana sources here, so moving a card off it finds a land or a rock and never a creature. And anything moved onto the battlefield arrives tapped, which is Rampant Growth exactly and Nature's Lore a turn late.

## 0.158.0

- **Tell the simulator what a card actually does.** Deck stats now has a "Card behavior" section listing every card in the deck alongside what the model currently thinks it does. Most of them say "Do nothing", because the card database only reads what a card does unconditionally, on resolution, to you — anything behind a trigger or an "if" reaches the simulator as a blank. Pick a card and write the rule yourself.
- **Two dropdowns, in the order you want them.** A trigger (when played, or each of your upkeeps), then a sequence of steps: draw, mill, discard, scry, surveil, or create Treasures. Each step's X is a fixed number or something the game knows — the cards in your hand, the lands you control, the turn number. The steps run in the order you wrote them, so a loot that discards before it draws draws for a smaller hand, and the simulator plays it out that way.
- **The editor opens on what the card database already read.** A card it understands shows up pre-filled in the same grammar: Bedlam Reveler opens as "draw 3, then discard X (X = cards in your hand)". Change a step and it becomes yours; "Back to the database" puts it back.
- **Behaviors are saved with the deck and sync between your devices.** The same card in a different deck keeps its own answer.
- **The coverage line under the charts counts them.** Everything else it says is an argument that the curves are pessimistic; a card you authored can push them the other way. So it ends with how many cards play out your way, and the graph stays as honest as it was.
- Not yet: attacking, dying, being discarded, casting from the graveyard, and anything that reads the battlefield (sacrifice, flicker, "the greatest power among creatures"). Those need game state the simulator does not keep yet, and nothing is offered in the editor that it cannot actually play out.

## 0.157.1

- **"Watch one game play out", under the deck stats charts.** One game, dealt and written down turn by turn: the opening hand, every card drawn, which land it played and which ones it turned down, every permanent it tapped and what each one paid for, what every spell did when it resolved, and why it stopped casting. "Deal another game" deals another.
- **It is the same simulator, not a friendlier copy of it.** The trace runs the sequencer that produced every percentage in that sheet, with the game count set to one. An average is either right or invisibly wrong; this is how you tell which.
- **Fixed: Treasures lived too long.** A Treasure spent on colour rather than on quantity was not being sacrificed, so a Lightning Bolt cast off a Treasure because your only untapped land was an Island kept the Treasure anyway. Found by reading the trace, which is what it is for.
- Two copies of the same spell cast in one turn no longer both claim the whole turn's mana in the breakdown.

## 0.157.0

- **The simulator stops casting your draw spells as blanks.** A card that draws, loots, mills, surveils, scries or makes a Treasure now does it: the cards go into your hand, the Treasure goes onto the battlefield and pays for something, and the "How the game unfolds" charts move accordingly. A Phyrexian Arena keeps drawing every upkeep, a Temple scries as it enters, and an Exploration is a second land drop every turn instead of a card that does nothing.
- **A Treasure keeps until you need it.** It is made untapped and spendable the same turn, and it is only sacrificed on a turn your spending actually reaches past your lands and rocks.
- **New line under the charts: how much of your deck the model actually plays out.** "Of 100 cards in your library, this model plays out 70: 40 lands, 2 that make mana, 28 for what they do to your hand." It also names the cards it knows it is missing, using the same oracle tags the `otag:` search runs on: a draw spell whose draw hangs off a combat trigger is counted and said out loud rather than quietly left off the curve.
- **The lines are still a floor, and now you can see by how much.** Everything the model cannot read costs you the mana and finds you nothing, which is the right answer for a removal spell and the wrong one for a deck built on triggers.
- The simulator flips a coin wherever its policy has no real preference: which of two equally good lands to play, which of four identical lands to fetch. Hand order used to decide, and hand order is not a decision.

## 0.156.0

- **The card database now knows what your spells do, not just what they cost.** Every card that draws, discards, mills, surveils, scries or makes a Treasure when it resolves now carries those numbers. 1,483 cards out of 36,636 earned one.
- **Nothing in the app reads it yet.** This is the groundwork for the next step: the simulator currently casts your draw spells as blanks, which is why the "How the game unfolds" charts say they are a floor. Shipping the card data first means the next release is a client update rather than another download.
- **A card only gets a number when it is unconditional, when it happens the turn you cast it, and when it happens to you.** A combat trigger, an activated ability or a kicker gets nothing, and neither does a spell that draws your opponent a card. Most of what Tagger calls a draw card gets no number here, on purpose. Better to say we did not model something than to quietly make your deck look better than it is.
- Brainstorm draws one card, not three.
- **Expect a card-data update after this one, and a full one rather than the usual few kilobytes.** The new numbers touch every row.

## 0.155.0

- **Deck stats now shows how the game actually unfolds.** Two charts over the first eight turns: how much mana you have against how much of it you spend, and how many cards you have seen against how many are still in your hand. Every other panel in that sheet answers a question about one card. This is the first one about the deck.
- **The gap between mana available and mana spent is the thing to look at.** A deck sitting on six mana on turn five and spending three has a curve problem no other panel here can see.
- **The simulator now plays the whole turn out.** It used to cast one ramp spell a turn and stop, because anything more meant tracking partly spent mana. It now spends down: ramp first and priciest first, then the rest of the hand, with a coin flip between equals. Two Signets on turn four is a line it can take now.
- **Fixed: the colored-source report no longer asks for lands that cannot exist.** Triple black on turn three in a 99-card deck needs 45 black sources. A deck with 41 lands cannot have 45 of anything, so the report was telling a mono-black deck it was short of black while the panel above it said the land count was fine. Where the target is out of reach it now tells you which turn the card does come online instead, and the collection fix panel stops offering lands for a gap no decklist can close.
- Everything that is not ramp still resolves as a blank: a draw spell that draws nothing, a Treasure that never appears. So the new curves are a floor rather than an estimate, and the sheet says so.

## 0.154.0

- **Deck stats now tells you how to fix the mana, out of the cards you already own.** The colored-source report says you are two white sources short; the new panel under it says you have a Tundra in your Duals binder and two spare Plains in a bulk box, and files them into the deck in one tap. No deckbuilding site can answer that, because none of them know what is on your shelf.
- **Cards another deck is holding are named, never suggested.** Your Modern deck's Hallowed Fountain is that deck's card. The panel tells you where it went rather than quietly taking it apart. A card in a binder or a box is spare; a card in a deck is not.
- The suggestions are checked against the deck's format, its copy limit and its commander's color identity, so nothing is offered that you could not legally play. A fetchland in your collection is scored for the lands this decklist actually runs, the same way the report scores one already in the deck.
- Nothing here suggests what to **cut**. Adding four lands to a sixty-card deck makes it a sixty-four card deck, and the odds only move all the way once you take four cards out. Which four is not a question arithmetic answers, and the panel says so.
- **Fixed:** the On curve panel's "On the play / On the draw" toggle was squashed to a 2px line on a phone.

## 0.153.2

- **The mana model stopped believing Scryfall about colors.** A card's "produces" list is the union of every way it could ever make mana, at any price. Nykthos was counted as a six-color source when its free ability makes one colorless; so were Crystal Quarry, Cascading Cataracts, Cavern of Souls, Unclaimed Territory and the whole Cave and Gate family. 135 cards now report the colors of the ability they were actually costed at.
- **Cards that double or hand out mana are no longer counted as if they made it.** Caged Sun has no tap ability at all and was shipping as a one-mana any-color rock. Vorinclex was filed as a mana creature, so the simulator would cast a six-mana 6/6 as ramp and then tap it. Mirari's Wake, Zendikar Resurgent, both Gauntlets, Joiner Adept, Cryptolith Rite, every Treasure-maker and every "enchanted land taps for" aura were in the same bucket. 532 cards left the source count and went back to being spells you cast.
- **Urborg and friends now make your lands what they say they make them.** An Urborg in a deck with ten Mountains makes eleven black sources and we were counting one. Same for Yavimaya, Chromatic Lantern, Prismatic Omen, Dryad of the Ilysian Grove and the Leyline of the Guildpact. This was the only place the model was too mean instead of too kind.
- **"Add three mana of any one color" is three of one, not one of each.** Lotus Field, Gilded Lotus, Jeweled Lotus and Black Lotus were being handed to the payment solver as three independent five-color sources, so a deck with one Lotus Field read as able to cast anything. It now picks a color, like the card does.
- **Lands that run out now run out.** Urza's Saga taps for three turns, Peat Bog for two activations. Over an eight-turn simulation a Peat Bog was being credited with sixteen mana.
- **Lands that cost you lands now cost you lands.** Lotus Field turns three permanents into one, so the land-count verdict judges the deck against two fewer. A Karoo returns a land to your hand instead, which is land-count neutral and costs you a mana on the turn — both are modelled rather than averaged into a fudge factor.
- **Exotic Orchard and Fellwar Stone read an opponent's board, and a goldfish has no opponents.** They count as mana that pays generic costs and no colored pip, which is honest in a way that claiming five colors was not. Reflecting Pool asks about *your* lands, so it resolves against your decklist like a fetchland does.
- **Fixed:** Crystal Vein and the sacrifice-land cycle were credited with two mana every turn forever off an ability that spends the land. Black Lotus and Lotus Petal were treated as permanent sources rather than one-shots.
- A card with several free mana abilities keeps all their colors: Shivan Reef prints "{T}: Add {C}" and "{T}: Add {U} or {R}" and is a source of all three.
- This moves every card in the database, so your next card-DB refresh is a full one rather than the usual few kilobytes.

## 0.153.1

- **Your commander goes first in the On curve panel, with its own chart.** It is the card the deck is built around and the only one you are guaranteed to have, so it gets the top of the panel instead of a slot in a list sorted by whatever is worst.
- Because it waits in the command zone rather than in your library, its number is purely about your mana: no draw step involved, and every game in the run counts toward it. Commander tax is not counted, so it is the first cast, not the one after they killed it.
- It is no longer averaged in with library cards that happen to share its printed cost. Those are two different questions and pooling them made the more certain answer worse.

## 0.153.0

- **On curve: the simulator.** Every number in the deck stats sheet up to now was a count. This one deals twenty thousand games, mulligans them, plays the land drops out in order and asks whether the mana was actually there. It is the only engine here that can see the difference between a tapland played on turn one and the same tapland on turn three.
- **Pick any card, get the curve.** How often your mana pays for it by each turn, with the turn it is trying to be cast on marked, plus how often you have drawn it by then and so how often you really cast it on curve.
- **It will disagree with the colored-source count above it, and it is usually right.** That check counts white sources and stops. This one also charges you for the lands you never drew and the ones that came down tapped, so a four-drop can have plenty of white and still not have four mana.
- **Fetchlands now cost the library the land they find.** Eight fetches over a single Island are one blue source here, the same as at the table, which is the caveat the colored-source panel could only print.
- Rocks, dorks and Rampant Growth-style ramp are played out too, and Commander's free first mulligan and always-in-hand commander are in the model.
- It says what it assumes, on its face: the mulligan rule, the land-drop policy, the confidence interval, and the things it leaves out (rituals, cost reducers, Treasure, card selection).
- **Fixed:** split, adventure and modal cards had both halves of their printed cost added together, so an Adventure creature costing {W} was checked as if it cost {1}{W}{W} and read as uncastable. Affects the colored-source report too.

## 0.152.0

- **Opening hand, in the deck stats sheet.** How often this deck gives you a seven worth keeping, what your average opening hand actually is once the mulligans are counted, and what each hand in between is worth. A 24-land sixty keeps 84% of its sevens and starts on 6.8 cards.
- **What a bad hand is really worth.** One land is 18% to have three by turn three; two lands is 66%; a seven you would have kept is 89%. That is the comparison the table is for, so you can see how far off the hand in front of you is instead of guessing.
- **Your keep rule is a search, and a pair of steppers.** Two to five lands out of the box, and `is:untappedsource` or `cmc<=2 -type:land` if that is the rule you actually play by. Move the minimum and watch what it costs you in cards.
- Commander's free first mulligan is in the model, so an EDH deck keeps a seven 97% of the time and averages a full seven cards.
- What it will not do is tell you to mulligan. Shipping a hand trades a card for a better land count, and this panel counts lands, not cards. The simulator that can answer that is the next piece.

## 0.151.1

- **Fetchlands count as sources now.** A Scalding Tarn taps for nothing, so it was invisible to the colored-source report, which on an eight-fetch manabase was not a rounding error: a UR deck's turn-two Counterspell read 29% when the honest figure was 69%.
- **What a fetch is worth depends on your deck, so that is how it is worked out.** It counts for every color of every land it could actually find in your list. A Scalding Tarn in a deck running Hallowed Fountain is a white source, because a Hallowed Fountain is an Island. A Prismatic Vista in a deck with no basics finds nothing and counts for nothing.
- **Fetches that cost you a turn are treated like taplands.** Evolving Wilds puts its land down tapped and Grasslands enters tapped itself, so both count from turn two and both now show up in the tapland tax, where they were escaping it before.
- One caveat the panel states: each land can only be found once, so eight fetches over a single Island read friendlier here than they play.
- Your card database gained one fact per card for this, so you will be offered a card-data update after this release.

## 0.151.0

- **Colored sources, in the deck stats sheet.** How many cards tap for each of your colors, and which card your mana lets down worst: "2 white sources short for Wrath of God on turn 4". Cards that clear the bar stay out of your way; the ones that don't are listed worst first.
- **A card your deck makes no mana for at all reads "never".** That check is a real payment solver rather than a source count, so it catches the case counting misses: two duals that each make white can't both pay the white pips of `{2}{W}{W}` when one of them is needed elsewhere in the cost.
- Taplands count from turn two and mana rocks from a turn after you could cast them, so the number is what you can actually tap on the turn in question, not what is in the list.
- The odds are exact for your library's real size, at Karsten's 90% bar, on the play, with no mulligans. That last part makes them stricter than his published tables by two to four sources, since his simulations get to mulligan for a source. The sheet says so.

## 0.150.1

- **Fixed: the deck stats charts were flat on a phone.** The mana curve and the new draw-odds chart both collapsed to their axis labels once the sheet was taller than the screen, which on a phone is always. Both stand up properly again, and the sheet scrolls.

## 0.150.0

- **Draw odds, in the deck stats sheet.** "What are the odds I have three lands in my opening hand?" now has an answer, and so does every question shaped like it. Pick a group of cards, say how many you want, and read the curve: opening hand, then turns one through six.
- **The group picker is the search bar.** Anything you can search, you can count: `type:land`, `otag:removal`, `cmc<=2 -type:land`, a card name, `c:r produces:r`. Five presets (lands, ramp, removal, creatures, cheap spells) are one tap, and the panel lists which cards it matched so you can see the search did what you meant.
- On the play or on the draw, and at least one through six copies. The numbers are exact hypergeometric odds, not a simulation, so there is no margin of error to squint at. They assume no mulligans and no card selection: fetching, scrying and digging all beat them.
- In Commander the library is the 99, and a commander that matches your search is called out separately, because you always have it and never draw it.

## 0.149.0

- **Deck stats, from a deck's "..." menu or the line under the legality panel.** The mana curve as a histogram, your land count weighed against Frank Karsten's rule of thumb for the curve you actually built, and what your tapped lands cost you: "8 of your 24 lands always enter tapped. Expect to lose about 1.3 mana over your first 4 turns."
- **The line under the legality panel says the headline without opening anything**: land count, how many enter tapped, and whether that is about right for the curve.
- Lands that only *sometimes* enter tapped (shocks, checks, fastlands) are counted separately and stay out of the tempo number, because you decide when those cost you. Modal cards with a land on the back count as both a land and a spell, and the sheet says so. Cards whose mana output depends on the board get a footnote rather than a made-up number.
- Commander decks count the commander as a card you cast, and get Karsten's 99-card baseline rather than the 60-card one.

## 0.148.2

- **Search by the mana a card makes.** `produces:g` finds everything that taps for green, lands and rocks and mana creatures alike. `produces:wu` wants both colors, `produces:c` is colorless mana, `produces=wu` is exactly those two and nothing else, and `produces>=3` finds your three-color fixing. Works anywhere the search bar does, so you can point it at your own collection.
- **`is:tapland` knows the difference between "always" and "sometimes".** A Jungle Hollow always enters tapped; a Glacial Fortress only does when you are short on lands. Both print "enters tapped" on the card, so `is:tapland` is the ones that really always do. `is:untappedsource` is the other side of it, and `is:manasource` is anything that taps for mana at all. Try `is:untappedsource produces:w t:land` when a double-white two-drop keeps sitting in your hand.
- The card database gained two new facts per card to make this work, so you will be offered a card-data update after this release. It is a bigger one than usual, once.

## 0.148.1

- **Sort any card list by release date.** New sort option on your collection, wishlist, decks, binders, boxes, other people's lists and the card database. Your own lists order by the printing you actually hold, so a binder reads as a timeline of your cardboard; the card database orders by when the card first appeared, so a reprint sorts to its debut rather than its latest treatment. Sets that shipped the same day stay together, and within a set the cards come out in collector-number order.
- **The year shows on the cards while that sort is on.** A grid of card art says nothing about the order it is in, so each card wears its release year in the corner (and next to its name in list view) for as long as you are sorted by release. Hover it for the set and the full date. Switch to any other sort and the year goes away again.

## 0.148.0

- **See which formats a card is legal in, from the card sheet's "..." menu.** "Format legality" lists Standard, Pioneer, Modern, Legacy, Vintage, Pauper and Commander with the card's standing in each: green for legal, red for banned, amber for restricted, grey for not legal. Handy before you sleeve up a card you half-remember getting banned.

## 0.147.9

- **Tap a sealed product to see what's inside it.** "Find sealed products with this card" used to name the precons and stop there; now every result opens a grid of the cards that product ships, in the exact printings it ships them in. The card you looked it up with is marked, and tapping any card opens it like a card anywhere else in the app.
- **The add and open sheets show cards instead of a list of names.** Choosing "Open it, add the cards", either on the way in or on a box off the shelf, now shows the same grid with set symbols, foils and prices, so you can see what you are about to add. List view is a tap away if you prefer the names.

## 0.147.8

- **A foil card is now valued against what you paid for the foil.** The value change on a foil weighed your foil purchase against the plain version's price, which turned every foil you own into an invented loss. It now compares today's foil price to what that copy cost, and a card you hold both plain and foil gets a figure for each instead of one blended average.
- **The price chart says which price it draws.** We record the nonfoil price daily and nothing else yet, so the chart's line is the nonfoil one. On a foil the big figure above it is today's foil price, a footnote explains the difference, and the "paid" line is left off the plot rather than squashing the line it can't honestly be compared to.
- **An estimated starting price admits it.** Where we have no price on record for the day a foil came in, the change is worked out from the nonfoil price, and the sheet marks it "(est.)" and says so in full on the chart. Foils bought before the app priced foils separately are flagged the same way.
- **Cards priced only in dollars get a starting price too.** An acquisition with no euro quote for its finish now records the dollar quote converted, instead of recording nothing.

## 0.147.7

- **The collection's price sorts are now "Value change" and "Value change %", measured since you got the card.** They sort by the very figure the card sheet prints, so a card can never rank by one number and show you another. Yesterday's seven-day window is gone: for how the market moved over a set span, Price movers still has 7, 30 and 90 days.
- **Cards with no recorded purchase price get one worked out.** What you told us you paid wins, then the price we stamped on the day the card went in, and failing both, the recorded reading closest to that day. Cards you owned before the app kept a history are valued from the first reading we ever took, so your oldest cards join the sort instead of sitting at the bottom of it. An estimated figure says "since you got it" rather than "since you paid", and hovering it tells you what the card was worth back then.
- **The price chart and the History tab use that same starting price.** The chart draws its cost line for cards that never had one, and the History tab's value change stopped ignoring the copies the sheet above it was already counting.

## 0.147.6

- **Sorting by price change actually sorts now.** The two price-change sorts measured each card from its own first recorded reading, which is a different day for every card: one you added three months ago showed a three-month drift, one added yesterday showed a flat zero, and opening a card's sheet quietly backfilled its history from the server and stretched its window again. So the list ranked your collection by how long it had been tracked rather than by anything about the price, which read as no sorting at all. Both sorts now measure the same seven days for every card, the same window the up and down arrows on the tiles use, and say so in their names. A card too new to have a week of readings sorts to the end instead of pretending it hasn't moved.
- **A dollar move and a euro move are compared properly.** Price change put a $10 move above an €9 one because it never converted, unlike the price sort next to it. Both are now weighed in your own currency.

## 0.147.5

- **The Special field counts instead of trailing off.** Tick two things about a copy and the dropdown said "Altere…", which told you less than nothing. It now reads "2 selected", spells them out on hover, and the line above the row still names the whole lot.
- **The four dropdowns share out the width by what they hold.** They were an equal quarter each, so "Nonfoil" sat in room it didn't need while its neighbour ran out of it. Now the long answer gets the slack the short ones aren't using.

## 0.147.4

- **The card sheet's dropdowns open inside the sheet.** Condition, finish and language were native dropdowns, which the phone drew as a box in the middle of the screen and the desktop as a panel floating off the field: two shapes for one control, neither of them part of the form you were filling in. They now unfold under the row like Special always did, and the sheet grows to make room. Only one is open at a time, so picking a language puts the condition list away.
- **The lists all look the same and stop at five rows.** Special's checkboxes and the other three sit at the same line spacing, and a long list (eleven languages) scrolls inside itself rather than pushing the buttons off the screen. It opens with the current answer already in view.

## 0.147.3

- **The rules text moved up beside the card art.** It's the thing you read, so it sits at eye level with the picture, and what your copy is worth plus where it's filed moved down to lead the form. The text is never clipped or folded away any more, in any version of the sheet, so highlighting a phrase to search the database for it always works without a tap first.
- **The edition line says the set code, not the set name.** "9ED · #268" instead of a set name that ate the whole line and pushed the collector number off the edge. The symbol still names the set if you hover it.
- **Condition, finish, language and "special" are four dropdowns on one line.** Altered/signed/misprint is the fourth one rather than a link under the form, and copies for trade sits next to the quantity again. Nothing on the sheet hides behind a link to a field any more, slot tags included.
- **A tall card sheet grows instead of scrolling.** A card with five abilities, or a form with every control open, expands the sheet up to the search bar before anything has to scroll.

## 0.147.2

- **`set:` now shows you the set.** Put `set:blb` in the card search and the results stop being one tile per card and become one tile per printing that set actually holds, whatever printing you normally prefer to see. `forest set:blb` lays out all five Bloomburrow Forests side by side instead of picking one for you, and tapping any of them opens on that exact printing, ready to add.
- **The search bar suggests set codes.** Type `set:` and it lists sets newest first; type any of the name and it narrows, with the full set name beside each code — nobody remembers that Jurassic World Collection is `rex`. The same dropdown that has been completing `otag:` for a while now does sets too.

## 0.147.1

- **Search stops caring about apostrophes, hyphens and commas.** Typing "lions" now finds Lion's Eye Diamond, "shizo deaths" finds Shizo, Death's Storehouse, and "bond kin" finds Ainok Bond-Kin. Punctuation in a card name no longer has to be reproduced exactly, in the card search, your own lists, or an imported file.
- **Æ works both ways.** "Æther Charge" and "aether charge" find the same card, so an old card can be typed the way it's printed.

## 0.147.0

- **The card sheet has been rebuilt around the card.** The picture is half again as big on a phone, and on a desktop the sheet is a proper two-column window: the card at something close to its real size on the left, everything you answer on the right, and the rules text at full length instead of scrolling inside a two-inch box. The fullest version of the sheet (a card in a deck) used to want more than a phone screen; it now fits one, with a bigger picture than before.
- **The Details / History tabs are gone.** Details was never a tab, it was the sheet: the price and the "filed in" pills above the strip and the Save button below it both belonged to it, so it charged every card sheet in the app for a switch that only moved a third of what you were looking at.
- **The card's history moved into the ⋯ menu, as "Collection history".** "History" never said whose. It's yours, for this card. The menu also picked up **Price history**, which until now was only reachable by tapping the little sparkline (so it was invisible on a card we have no trend for yet), and **All printings**, which has gained a search box, so a card with forty printings no longer means scrolling forty pieces of art to find the Modern Horizons one.
- **Condition, finish and language are one line.** "NM · Foil · EN", or "Any condition · any finish · any language" on a wish or a deck slot, tappable to open the three fields. And nothing on the sheet is greyed out any more: someone else's wish, or a copy of yours you aren't editing, shows its answers as text instead of as dead dropdowns you have to work out are dead.
- **The answers almost nobody gives are links until you want them.** Copies for trade, "altered, signed, misprint", and slot tags now arrive when you ask for them, and arrive already open when the card already has one.
- **Which printing you're looking at sits beside the card art**, where changing it changes what you see, rather than as the first field of the form.
- **Close is an ✕ in the top corner**, in the same place on every mode, so the button row can hold what you actually came for: a card you're only looking at offers "Add to collection" and "Add to wishlist" there, and a copy you own offers "File away" and "Edit".
- **Renamed:** More -> "Edit history" is now **Collection history**. Same page, and the line under the title says what it holds.

## 0.146.0

- **A card in a language you don't collect in now flies its flag.** Set the language you collect in under Settings -> Language (English out of the box) and every copy in a different one gets a small flag beside its badges: your collection and tradelist, wishlist lines that pin a language, deck, binder and box slots, other people's published lists, and the pile a trade partner pushes across the table. All eleven languages Magic prints in are drawn, so you can tell a Japanese Kor Outfitter from a Korean one at a glance instead of reading the fine print under the name.
- Set it to something other than English and it works the other way round: your English cards are the ones with a flag on them.

## 0.145.4

- **The "Since acquisition" view was quoting two different numbers as if they were one.** The big figure is what the pile has gained on what it cost, but the line beside it added how far that gain had travelled since the chart began, then labelled the pair "of what it cost" (only the percentage was). It now says the one number twice: the gain, and the gain as a share of what you paid, which is what the Cost and Worth boxes underneath already add up to.

## 0.145.3

- **A card's price change is now measured against what you paid for it.** "Up 87% since 18 May" was a fact about how long we have been recording prices, not about your money. Wherever an acquisition price is on record, the card sheet and the full price chart now lead with the gain (or loss) on what the copies cost you. Cards that came in without a price (a scan, a gift, a trade) still show the recorded movement.
- **The price charts pan and zoom.** Scroll or pinch to zoom in on a stretch of the line, drag to move along it, double-tap or hit "Reset zoom" to go back. The axes, the high/low readout and the day count all follow the window you are looking at. Works on the card chart, the collection value chart and the sealed shelf chart.
- **Decks, binders and boxes have a total value in the header, and it opens a chart.** Same readout the collection page carries, in the same space beside the options menu. Tapping it opens that container's value over time, with a "Since acquisition" view that measures the cards filed there against what you paid for them.
- **Removed:** the little line graph on a container's History panel. It was drawing card counts with the price chart's visuals, which made it look like money when it never was.

## 0.145.2

- **The collection no longer greets you with "0 entries · 0 cards" while it loads.** Nothing was ever missing: your cards live on the device, and that line was the screen counting rows it hadn't finished reading yet. It now counts straight off the collection itself, so the real number is there almost immediately, and the cards are stood in for by card-shaped placeholders instead of the word "Loading". Same in list view, and on the tradelist.
- The launch bookkeeping that used to run the moment the app opened (daily price snapshots, sync, exchange rates, image-cache trimming) now waits for the app to finish drawing. It was competing with the very screen you were waiting for.

## 0.145.1

- **Fixed: `otag:` searches found nothing after updating to 0.145.0.** The app shipped with tag search, but the card database it was talking to was rebuilt from a cache that predated the feature, so there were no tags in it and every `otag:` query came back empty. The build now rebuilds the card database whenever the code that produces it changes, and the app re-checks for the tag list after any card-data update instead of trusting a "no tags here" answer it got before the data landed. You'll be offered a card-data update once the rebuilt database is published; take it and tag search starts working.

## 0.145.0

- **Search by what a card does, not just what it says: `otag:`.** Scryfall's Tagger community labels cards by function, and those labels now ship with the card database. `otag:removal`, `otag:ramp`, `otag:tutor`, `otag:pinger`, `otag:shockland` — around 4,500 tags covering 93% of cards. Tags nest, so `otag:removal` finds everything tagged under it too, and `otag:shockland` finds all ten shocklands even though none of them carries that tag directly. It combines with everything else: `otag:removal t:instant id<=wu mv<=2`. Type `otag:` in the search bar and a list of tags drops down, broadest first, so you can find what exists without leaving the app. `function:` and `oracletag:` work as synonyms, and it works on your own lists too, not just card search.
- Flavour trivia is left out on purpose. Tags about how a card's name scans or whether its type line is unique (`alliteration` alone covers 4,418 cards) would drown the useful ones, so 57 of them are dropped before the database is built.
- The card database grows by about 0.7 MB for this. Tags refresh weekly rather than nightly, so the community's constant retagging doesn't turn into a daily download.

## 0.144.2

- **"Assemble from my collection" now leads with the copies the slot actually asked for.** A list that names a printing, a finish, a language or a condition is telling you which piece of cardboard it wants, but the picker still showed newest edition first, so the copy you meant could be five tiles down. Those copies now sort to the front, closest match first. A slot that names nothing is unchanged: newest edition, best condition, same as before.

## 0.144.1

- **Re-scanning a deck, binder or box now files the cards you scanned into it.** A re-scan set the right cards and counts, but left every line as a decklist entry: no printing, no condition, so nothing turned green and the container wasn't holding your copies. Scanning is you putting physical cardboard somewhere, so it now writes the copy the camera saw, exactly like "Scan cards" always did. A line you pasted in gets pointed at the copy it turns out you own (tags and notes on it stay), and a line already holding another printing follows the card you actually sleeved. That also means a re-scan of a deck whose counts already match is no longer a no-op: it says "same cards as before" and files them.
- **Fixed:** a container holding two printings of one card could come out of a re-scan with the wrong counts, because the diff only looked at card names. It now reconciles copy by copy.

## 0.144.0

- **Filing from a card's sheet asks which copies are going in.** Own more than one copy and a "Which copies?" step now sits between picking the deck, binder or box and the write, built on the same grid as "Assemble from my collection": every copy you own as a tile, each saying where it lives right now. Tap a copy to send it, tap it again for a second, once more to take it back, then File. The copy you opened the sheet on starts out picked, so the quick case is still two taps. Copies the container already holds are greyed out with their pill as the reason, and picking one that's in another deck still raises the move-or-both question. Own one copy and nothing changes: it files straight away.

## 0.143.3

- **Filing a card somewhere that already holds copies of it tops the container up instead of over-promising.** Own two Bishops of Rebirth, keep one in your White box, then file the other from the card sheet and the box used to claim three of them, with an amber "3 filed / 2 owned" warning against yourself. No deck, binder or box will now claim more copies of a card than you own, so that filing puts the loose copy away and stops there. If every copy is already in there it says so instead of filing again, and the toasts count what actually went in. The move-or-both question still comes up when some other container is holding the copy you are filing, so a card coming back out of a deck still works the way it did.

## 0.143.2

- **"Filed: Nowhere" stops hiding the copy still in the shoebox.** Own two of a card, file one into a deck, and the filter dropped both: it asked "is this line filed anywhere?" instead of "is any copy of it loose?". Now a line with copies left over shows under both "Filed: Nowhere" and "Filed: Somewhere", because that is the truth about it, and selecting everything under "Nowhere" grabs the loose ones again.

## 0.143.1

- **"Last edited" now means the copy you actually edited, and it stays put.** Sorting by it used to throw a freshly-changed card to the top for a moment and then drop it back down. It was reading the card's history log rather than the copy itself, which is both slower and blunter: your English and your Italian copy of one printing shared a single value, so neither could ever come out above the other, and one "any printing" Forest wish dragged every Forest you own up with it. It now reads each copy's own timestamp, so exactly the piece of cardboard you touched moves, and it moves once. Filing a card into a deck, binder or box, or pulling it out again, counts as touching it too.

## 0.143.0

- **Mark the cardboard that isn't ordinary: altered, signed, misprint, miscut, crimped.** A "Special" dropdown on a collection copy takes any combination of the five, and a copy carrying at least one wears an amber **A** on its tile and next to its name, with the details in the subtitle. Ticking a box splits the copy onto its own line, so your altered Bolt stops sharing a row with the plain one, and a plain copy you add later never lands on the altered one. Nothing about matching changes: a signed card still fills a deck slot, still answers a wishlist line, and still counts toward what you own.

## 0.142.0

- **Decks can be archived.** An Archived folder sits under the deck list, greyed out until you put something in it. Archiving takes a deck out of the list but keeps everything about it: the list, the printings, the history. Archiving asks whether to unfile its cards too, so you can take the deck apart and hand the copies back to your other decks while the list it was survives. Archived decks are also out of "All decks" and out of their folder's count. Restore one from its options menu, either in the archive or on the deck's own page, where an ARCHIVED tag now shows.

## 0.141.9

- **The collection, wishlist and tradelist give the cards the top of the screen.** The blurb under each title is gone, the title is smaller, and the entry count moved up beside it, so the grid starts about a third of a screen higher. The list/grid switch now sits at the right end of the toolbar row. Another user's "See all" list lost its own search box (the header search already covers their lists) and its heading no longer stacks up four lines tall.

## 0.141.8

- **The search bar starts on every card, and each list got its own search button.** Opening search from the header used to pre-pick the list you were standing on, which hid the card you were looking for whenever you meant to add one. It now searches the whole database, and the magnifying glass next to Select searches just that collection, tradelist, wishlist or price movers list. The scope pills still switch either way round.

## 0.141.7

- **Bloomburrow's paw print no longer shows up as Phyrexian mana.** The "Season of ..." sorceries and Blustering Barnyard spend paw prints on their modes; the app was drawing the Phyrexian pip there instead, which reads as a completely different cost.

## 0.141.6

- **Cards load a whole number of rows at a time.** A batch used to end mid-row, and a half-empty last row looks like the end of your collection, so people stopped scrolling before the next batch loaded. The count now rounds up to fill the row, however wide your screen is.

## 0.141.5

- **The value and the "..." button on a deck, binder or box row sit at the right edge now.** They used to trail whatever badges the row happened to have, so they stepped left and right down the list; now they line up in a column you can run your thumb down.

## 0.141.4

- **Visual stacks are the view you get by default now, on the trade board and in the scanned card list**, and the card at the bottom of a stack always shows in full. That bottom card is the one you just scanned or added, so it is the one you most want to look at, and a stack that ended in a sliver of a card looked cut off. Card tiles and plain rows are still one tap away on the toggle.

## 0.141.3

- **Both card layouts in the scanned-cards list show prices now, and the list totals what you scanned.** The plain rows were the ones missing a price; they have one under the printing line. A "Total value" figure sits above the Add button, so you can see what the pile in your hand is worth before it lands in the collection.

## 0.141.2

- **Finish, condition and language in the scanner are buttons that cycle now, not dropdowns.** Tap one and it steps to the next value, wrapping round at the end, so tagging a foil or a Japanese card is one tap instead of a tap, a list and a second tap. The buttons are bigger than the old dropdowns were, and a pinned value still wears its padlock. On a keyboard, shift-click or alt-click steps backwards.

## 0.141.1

- **The scanner's card row shows the set symbol above each card instead of below, and bigger.** The plus and minus buttons on the cards now sit in their own rings, so they stay visible on light borders and busy art rather than disappearing into it.

## 0.141.0

- **A new "visual stacks" view for the trade columns and the scanned card list.** The cards lie on top of each other down the column so only each name and mana cost shows, which leaves the space beside them for the set, the quantity and the price. Tap a card and the rest of it slides out, together with its quantity buttons and a way into its details; tap it again and it goes back on the pile. Pick it with the toggle on the trade board or in the scanned cards list. Card tiles and plain rows are unchanged and still the default.

## 0.140.6

- **The scanner's card row rewinds to the start for every new card.** It already did that when the next card was a different one, but scanning a second copy of the same card left the row wherever you had scrolled it, so the printing under your thumb was the one you picked last time rather than the first match.

## 0.140.5

- **The scanner's card row stops moving while you are picking a printing.** Scroll it or tap it and the row is yours: a thin bar along its top edge shows how long it stays put, and a card that comes into frame meanwhile waits its turn instead of shoving the printings sideways just as you tap. The bar turns purple with a "New card" chip when one is queued, tap that to hand the row over early, or take the card out of frame and the next one comes straight in. Scrolling back to the start also gives the row back at once.
- **A confirmed edition no longer jumps to the front of a row you are reading.** The reader still marks it with the green check, it just stops rearranging the printings under your finger once you have started browsing them.

## 0.140.4

- **Scanning cards into a deck, binder or box now asks about your collection too, even for cards you already own.** It only ever offered to register the ones you owned no copy of; a pile that mixed new cards with old ones left the old ones with nowhere to go. Every scanned card you already have now gets its own choice: *Skip* (the copy is just being filed), *Add* (it is a second copy) or *Update* (same card, but this is the printing you actually hold). Same three choices, same wording as scanning straight into the collection.

## 0.140.3

- **Escape gets you out of select mode.** Reaching for the ✕ on the bulk bar was the only way back out. Works anywhere selecting works: decks, binders, boxes, collection, wishlist.

## 0.140.2

- **The keyboard cursor is actually visible in grid view now.** The last release stopped it hiding under the tab bar, but on card tiles the highlight was a thin line drawn straight onto the card's own black border, and on a card you don't own yet it faded out along with the tile. It's a proper ring standing off the art with a soft glow, and the card you're pointing at stops being greyed out while you're on it. Nesting still works: outer ring is where the cursor is, inner ring and checkmark is what's selected.

## 0.140.1

- **Arrowing through a deck shows you where you are again.** The keyboard cursor's purple outline was real all along, it just kept parking the card underneath the tab bar at the bottom of the screen, so every arrow press past the fold looked like nothing happened. Cards now scroll to somewhere you can see them, in lists and grids, and with the bulk-action bar up too.

## 0.140.0

- **The scanner's set pin is a proper edition picker now.** It used to be a checkbox that took its set from whatever card happened to be in frame, which on a card with twenty reprints pinned the wrong set about as often as the right one. Pick the set from a list of that card's editions instead, set symbol and year included, with the ones the scan matched at the top and a search box for the other thirty.
- **A pinned set pinpoints the edition faster.** The reader only has to tell the pinned set's printings apart, and when the pin leaves a single printing standing it doesn't run at all: the green check lands the moment the card locks, and auto-add drops the copy in without waiting. Pin the pile's language too and the reader is skipped entirely.

## 0.139.1

- **`?` opens a list of every keyboard shortcut**, which until now were all invisible. Also under More, for anyone who was never going to guess that `?` did something.
- **`+` in the search results adds the card you're pointing at.** Type a name, point at the result, tap `+` twice for two copies, keep typing. Building a list stops being a trip to the mouse for every card. It adds wherever the search was opened from: the deck you're standing in, your collection, your wishlist.
- **`/` jumps to the search box**, same as Ctrl+K but one key.
- **`v` switches between list and grid.**
- **`x` ticks the card you're pointing at** for a bulk action, turning select mode on if it was off. Point and tap down a list instead of clicking every row.

## 0.139.0

- **Deck building from the keyboard.** Point at a card in a deck, binder or box and press `+` or `-` to change how many copies it wants. Down from one takes the card out, which is safe to do on a keystroke now that Ctrl+Z is there to put it back. `Enter` opens the card, `Delete` removes it.
- **Arrow keys walk the cards**, so you never have to reach for the mouse to get to the next one. They move through the deck the way you read it: across a row of tiles, down to the next one, straight through from mainboard to sideboard. Whichever card you last pointed at, by mouse or by key, is the one the other keys act on, and it wears a thin outline so you can see which that is. Escape lets go of it.
- **Ctrl+K jumps to the search box** from anywhere in the app.
- **A run of `+` presses is one line in the edit history, not four.** Taking a card from one copy to four now reads "Storm Crow +4" rather than four separate entries, and one Ctrl+Z takes the whole run back. Presses in the other direction stay separate on purpose, so undo always has something to reverse.
- None of these fire while you're typing, and none of them exist on a touchscreen, where there's no card to point at.

## 0.138.0

- **Copy, cut and paste cards.** On a deck, binder or box: Ctrl+C copies what you've selected, or the whole thing when nothing is selected. Paste it into Discord or a notepad and you get an ordinary decklist. Paste it back into the app and the cards arrive exactly as they left, right down to which printing, finish and condition each slot asked for, rather than a list of names you have to pick editions for all over again.
- **Ctrl+V on a decklist from anywhere else imports it.** Copy a list off a website, press paste on a deck, and the usual import review opens already filled in. No more finding the import panel and pasting a second time.
- **Ctrl+X moves cards between decks.** Cut marks the cards with a dashed outline and leaves them where they are; the move happens when you paste. Change your mind and never paste, and nothing was lost. The whole thing lands as a single move in the edit history, and one Ctrl+Z takes it back, from either deck.
- **Ctrl+A selects every card on the page**, so building a selection to copy isn't sixty clicks. Pressing it twice keeps everything selected rather than throwing the selection away.
- All four leave your typing alone, and copying text you've highlighted on the page still copies that text.

## 0.137.0

- **Ctrl+Z undoes your last change, Ctrl+Y puts it back.** Cmd+Z and Cmd+Shift+Z on a Mac; Ctrl+Shift+Z redoes too. It only ever reverses something that happened where you are: fumble a card into one deck, wander into another, and pressing undo there will not start quietly unpicking the first one behind your back. Instead it says which deck your last change was in. It also stays out of the way while you're typing, so undo in a deck's name box is still the browser's undo of your typing. Nothing older than the current session is in reach of the key, on purpose: the edit history is where last week's changes get reversed, deliberately and with the entry in front of you.
- Redo is scoped the same way, and it declines rather than guesses: if you've changed those cards by hand since undoing them, putting the old version back on top would be a surprise, so it says what happened instead. None of this clutters the edit history. Undoing a change removes its entry, redoing writes one fresh entry, and no amount of pressing either key leaves a trail of "added, removed, added" behind.
- Behind the scenes: the app had picked up half a dozen private keyboard listeners over the years, each re-deciding for itself whether you were busy typing or covered by a sheet. Those questions now have one answer in one place, which is the groundwork for the rest of the deck-building shortcuts.

## 0.136.0

- **Undo is no longer only for the very last thing you did.** It used to be offered on the single newest entry in the edit history and nowhere else, which meant one unrelated change anywhere in the app put the mistake you actually wanted to reverse out of reach. Undo now asks the question that matters instead: has anything newer touched these same copies? If not, it can be reversed, whether it happened five minutes or five weeks ago, and whether or not you have the list filtered down to find it. When something newer *is* in the way, it says so rather than refusing without a reason.

## 0.135.11

- Behind the scenes: which thing covers which (header over page, tab bar under the search overlay, sheets over both, toasts over everything) was seventeen bare numbers spread across the stylesheet, several carrying a comment explaining which other number they had to beat. That is a ladder whether it's written down or not, so it's written down now, in one named list. Nothing moved: every layer computes to exactly the number it did before.

## 0.135.10

- Behind the scenes: the three scoped searches (into your own lists, into the deck or binder you're standing in, and into someone else's lists on Community) each carried their own copy of the same frame: the result count with the sort and view controls, the cards, the "load more as you scroll" sentinel and the "Nothing here matches." line. They now share one, and keep only what is actually different about them. The card-database search still has its own, because it pages by asking for more rather than by revealing more.

## 0.135.9

- Behind the scenes: the list/grid preference could in principle also hold "pile", a leftover from when goblin mode was a third setting rather than its own switch. Nothing could ever produce that value and the code threw it away on the way out, so every screen was handling a case that could not happen. Gone, and a stored leftover from an old install is now tidied up when it's read.

## 0.135.8

- **Buttons that fail now say so.** Most of the app's buttons hand their work to a background task, and if that task failed, nothing came back: no message, no retry, the button just looked dead. The scanner learned to report this a while ago, but only the scanner. Fifteen more of them now report the failure the same way, and it lands in the diagnostics log at About -> Copy diagnostics with it. Affected: editing a price in a card's history, creating a deck, binder, box or folder from a picker, tagging and renaming tags, dismissing a match, changing how many sealed boxes you own, and adding a suggested token.

## 0.135.7

- Behind the scenes: the card sheet does six jobs (add, edit an owned copy, edit a wish, edit a deck slot, edit a scan or trade line, or just show the card), and it used to work out which one by looking at which of a dozen optional inputs the caller had filled in. Callers now say which job they want. Nothing changes on screen; combinations that never made sense are simply no longer possible to write, and reading a screen's code tells you which sheet it opens.

## 0.135.6

- Behind the scenes: the fields a deck slot carries (its printing, what it asks of the copy, its tags, whether it's filed) were spelled out by hand in four places, all optional, so leaving one out was nobody's error. That is how 0.135.3's unfiled flag needed a follow-up. There is now one definition, worked out by subtracting a slot's identity from the stored row, and the screens that pass slots around copy them whole instead of field by field. No change to what the app does.

## 0.135.5

- **Fixed: a device on an older version no longer strips fields off your own data.** Every device rebuilt each row it pulled from the account out of the fields it knew about, so a phone or PC running a build older than a feature quietly wrote the new field away and moved on. That is what lost container kinds in 0.75.1, emblems in 0.134.7 and unfiled slots in 0.135.3, each needing a full re-download of the account to put right. Fields a device doesn't recognise now travel through it untouched.
- **Fixed: a new kind of data can no longer be skipped for good.** A device also used to step past rows belonging to a table its version didn't have yet, which is why unopened boxes added on a phone never turned up on a PC still on an older build. It now stops just short of anything it can't apply and picks those rows up after it updates.
- Behind the scenes: adding a field to synced data now fails the build until it's declared, so this class of bug is caught before release rather than by a tester weeks later.

## 0.135.4

- **Fixed: back can no longer skip a page when you close the search or a sheet.** Every overlay parks a throwaway history entry so back closes it instead of leaving the page you were on. Which entry belonged to which overlay was matched by URL, and every entry in the stack has the same URL, so an overlay that shut down while another sat on top of it could spend the wrong one. The next close then took a real page with it, and you landed one screen further back than you asked for. Entries are stamped now, and an overlay only ever spends its own.

## 0.135.3

- **You can now take cards out of the deck you're standing in.** Select cards in a deck, binder or box, tap Unfile and the list you're looking at is the first thing on offer. Before this it only listed the *other* places those copies were filed, which is no help when what you want to say is "these left this deck".
- **Unfiling from here empties the slot without editing the list.** The card stays on the decklist, still asking for exactly the copy it did (printing, finish, condition, language); it just stops holding one. The solid green "filed here" box swaps to the double checkmark, the row says "not filed here", and the copy is free for another deck with no filing conflict raised. That's the deck you pulled apart for parts but haven't given up on.
- **"File back here" puts them back.** It shows up in the same selection bar as soon as anything you've picked is out of the list. Assembling the deck from your collection, re-scanning it, or saving the card's own sheet also files it back.
- Taking cards out of another container still takes them off that list, as before. The picker now says which of the two you're about to do.

## 0.135.2

- **Fixed: pulling down to refresh works again.** Version 0.134.5 pinned the scroll gesture to the page to stop the bottom nav bar sliding half off the screen. It also took the browser's own pull-to-refresh with it, which was never the intent. Retracing it, the nav bar was already protected twice over: the page body has blocked the gesture reaching the browser since the first build, and since 0.12.1 the app scrolls an inner container so the document itself never moves. The half-hidden nav bar was almost certainly a slight pinch-zoom instead, which parks the fixed bar below the visible area until you pinch back out. Both rules from 0.134.5 are gone.

## 0.135.1

- **Fixed: the small print under a deck, binder or box in a list was rendering wrong.** The format, colour pips and card count sat at full text size in normal colour, pushed apart across the width of the row, instead of the small dim line they were meant to be. Two different screens had each defined a style called `.deck-meta`, and the deck detail page's version was quietly winning on every list in the app. The same line on the container picker, the emblem picker, the filing conflicts screen and profile pages was affected. Renamed one of them; the deck detail header is unchanged.
- **The app downloads about 33 KB less on first open.** The archive of older release notes and the two internal harness screens (`#/scan-test`, `#/avatar-lab`) now load only when something actually asks for them, rather than riding along in the file every device fetches on first load. The full release notes at About -> What's changed still list every version back to 0.98.0.
- Behind the scenes: two stylesheet rules that had been written out twice were merged, and the release notes are now split between a recent slice and an archive file.

## 0.135.0

- **Card search now sorts.** The search overlay gained the same Sort control every list in the app has: best match, name, mana value or price, either direction. Best match is still the default, so nothing changes until you ask it to. Sorting by price ranks the whole result set, not just the page you can see, so "most expensive first" on 2,900 hits really does put the dual land on top.
- **Search scoped into one of your lists sorts by that list's own options.** Hunt through your collection from a deck screen and you get price change, price change %, date added and last edited alongside the usual three, exactly as the collection page offers them. The same goes for your tradelist, your wishlist, the deck or binder you're standing in, and the lists of anyone you're browsing on Community.
- **It's the list's own sort, not a second one.** Reorder your collection from inside the search and the collection page has already reordered when you close the overlay. Before this, scoped search was always locked to A-Z with no way to change it.

## 0.134.9

- **Recent searches now hang off the search bar instead of taking over the screen.** Tap the bar and a small translucent panel drops down over your cards, browser-style: no boxes around the rows, and the collection stays visible behind it. Arrow keys walk the list and Enter takes the highlighted one, so a long Scryfall query is two keystrokes away without reaching for the screen.
- **The list also filters as you type and remembers 500 searches instead of 10.** Typing "goblin" narrows it to every past query with "goblin" anywhere in it, so an old `t:goblin o:"draw a card" cmc<=3` is findable weeks later. The × on a row still forgets it, and "Clear history" at the foot of the panel wipes the lot.

## 0.134.8

- **The app now carries the licences of the open source it is built on, at About -> Open source licenses.** Twenty-eight components, from React and Dexie to the Tesseract engine behind card scanning and the Keyrune and Mana symbol fonts, each with its copyright line and full licence text. MIT, BSD and Apache-2.0 all ask that those notices travel with the app, and they were not there before. The page is generated straight from what actually ships, so it cannot drift, and it loads only when opened.
- **Added: MTGJSON credited for sealed product data, which its CC BY 4.0 licence requires.** The About screen now also names TCGCSV and Cardmarket for sealed prices, Frankfurter for exchange rates, and Andrew Gioia for the two symbol fonts. Scryfall and the Wizards Fan Content notice were already there.
- Behind the scenes: the repository now states its own licence, and a comment claiming the Mana font was MIT has been corrected to the SIL Open Font License its authors actually released it under. Nothing about the app changes.

## 0.134.7

- **Fixed: a deck, binder or box emblem could go missing on your other device and never come back.** Emblems arrived in 0.133.0, and any device still running an older build at the time quietly threw the emblem away as it took the row in, then marked that change as seen. Updating the app afterwards didn't help: as far as it knew, it was already up to date. The app now re-reads your account once on the next open and puts the emblems back. Nothing else is touched, and edits waiting to go out still win.

## 0.134.6

- **"Pick one from my collection" no longer dead-ends when the edition you are holding was never added.** The copy picker now carries a "Not here? Add a copy" line under the grid. It opens the collection form for that card, and the copy you describe there goes straight into the slot you were filling, edition, condition, finish and language and all. Previously the only way out was to back out of the deck, add the card, and come back.

## 0.134.5

- **Fixed: tugging down at the top of a page slid the bottom nav bar half off the screen.** Not the pull-to-refresh kind, just an ordinary short swipe when there was nothing left to scroll. The gesture was escaping the page and landing on the browser itself, which answered by sliding its own chrome back in and shoving the tab bar under the edge of the display. The swipe now stops at the page, so Collection, Decks, Trade and More stay put no matter how hard you pull.

## 0.134.4

- **The trade tag and the wishlist star now fill in solid when the printing you are looking at is the one on the list.** Same step in certainty the second checkmark makes for your collection: a tinted chip means "this card is on that list somewhere", a solid one means "this exact printing is". The purple tag fills when the copies you have marked for trade are of the edition on screen, and the gold star fills when the wish names that edition, or when it is set to "any printing" and every edition counts. Hover or long-press either one and the tooltip spells out which case you are in.

## 0.134.3

- **Cards on your wishlist now wear the star wherever you meet them, and adding a card from its sheet says so before the sheet closes.** Searching the whole database and adding something to your wishlist used to look like nothing happened: the sheet just shut. Now the result gets the same gold star the trade board uses, so you can see at a glance which of these you're already hunting, and it shows up on deck slots you don't own yet too. Your own wishlist doesn't star itself, the same way the collection doesn't checkmark itself; what it shows is whether you've since picked the card up. Adding to your collection, tradelist or wishlist from a card sheet now answers in the button's place ("Added to wishlist") for a moment before the sheet bows out.

## 0.134.2

- **The release notes are now readable whenever you want them, not just once.** Every version's notes ship inside the app, but until now they flashed past in the popup after an update and were gone. Tap the app version in About and the whole history opens in a scrollable sheet, newest first, so you can go back and find the change you half-remember.

## 0.134.1

- **Fixed: two different printings of the same card added to a binder or box collapsed into one, and the printing you picked second was thrown away.** Nine Nazgûl arts went in and one came out, quantity ×2. The add was folding everything with the same name onto one line, the way a pasted decklist should, which is wrong for a shelf: the Revised one and the Fourth Edition one are two different pieces of cardboard sitting in there. A line is now identified by what it names — printing, finish, minimum condition and language — so the arts you picked stay separate, while adding another of a printing already filed still lands on the line that's there, and "any printing" adds still pool together. The + button in search results now files the edition you were looking at, too, instead of dropping it.

## 0.134.0

- **New accounts now start with a profile picture instead of a grey letter.** Everyone who signs up is dealt one at random from 145 hand-checked card arts, each already framed on the face, so the Community list looks like a table of players rather than a spreadsheet. It is yours from the moment you create the account: change it to any card in Magic from your profile, or remove it, and it stays that way. Accounts that have already saved a profile are left alone.

## 0.133.2

- **A symbol or set-symbol emblem can now be tinted.** Ten colours plus the default, on their own row above the picker: tap a colour and the whole grid previews in it, then tap the symbol you want. Tapping a colour when the deck already wears a symbol recolours it on the spot and leaves the picker open, so you can try a few against the list behind it. Tinting a mana symbol drops the coloured pip and draws the bare glyph in your colour instead, since a cream circle with a red W in it is nobody's idea of an emblem. Card-art emblems are unaffected, and the colour travels with the deck like the rest of the emblem.

## 0.133.1

- **Fixed: updating to 0.133.0 could leave a signed-in device stuck syncing, with most of the collection, decks and lists missing while cards flickered in and out.** Nothing was lost. The account on the server was never touched; only the copy on the device was, and it comes back on its own once this version has synced.

  What went wrong: 0.133.0 asked every device to re-pull its account from the start, which was never necessary for a brand new field. Worse, re-pulling did not work on an account with more than one page of history. The server hands back 2000 changes at a time, and when the device came back for the second page the server decided it had fallen too far behind and told it to start over from scratch, wiping what it had just received. Second page, start over, wipe, forever. Both halves are fixed: nobody is asked to re-pull for a new field again, and a device that is part-way through re-pulling now says so, so the server hands it the next page instead of sending it back to the start.

## 0.133.0

- **A deck, binder or box can now wear an emblem in the list instead of the same generic icon as everything else.** Three ways to pick one: a crop of any card's art, framed the same way a profile picture is; a Magic symbol from the bundled font, which covers mana pips, the tap and phyrexian symbols, card types, counters, keywords, the Ravnica guilds, the Tarkir clans, the Strixhaven colleges and a pile of watermarks; or the set symbol of any set the card database knows. Reach it from the ⋯ menu on a row, or by tapping the icon next to the name on the container's own page. The emblem also shows up when you file cards into a container, so the list you are aiming at is recognisable at a glance. It lives on the deck itself, so it travels with your account to your other devices and survives a device-to-device transfer.

## 0.132.0

- **The padlock ring on the scanner now shows the scanner closing in on a card, not just the countdown after it has.** It fills as the camera banks the frames that agree on what it is looking at, so a wobbly hand or a glared foil visibly knocks it back to empty and you can see why nothing is locking. The instant it comes full the card locks and the ring turns accent-coloured, then drains over the three seconds before the scanner is willing to take a second copy of that same card. Tapping the padlock at any point after the lock lets go immediately, exactly as before.

## 0.131.0

- **Card scanning can now work out the edition of an older card.** Pinning down which printing you are holding leaned on the collector number and the set code in the bottom strip, and both of those are modern inventions: the set code only turns up from Magic 2015 onward, the collector number only from Exodus in 1998. Older cards carry neither, so a 4th Edition Counterspell gave the scanner nothing to read and always dropped through to the manual picker. It now reads the copyright year as well, which every card back to Fallen Empires prints, and on a reprint that year is usually the only thing separating one edition from the next.
- **The scanner was reading only the left half of the bottom line.** The strip it looked at was measured on a modern card, where the collector number sits in the bottom left corner. On every frame between 1998 and 2014 the number is tacked onto the end of the copyright line instead, out to the right, so it was being sliced in half before the scanner ever saw it. That covers roughly 26,000 printings. It reads the whole line now, stopping short of the power/toughness box so a 1/1 can never be mistaken for a collector number.
- **When a card genuinely cannot say which printing it is, scanning now says so** rather than picking one and sounding sure. Alpha through Revised print no year, no number and no set code, so nothing down there can tell them apart, and two candidates sharing a year is a coin flip rather than a reading. Those scans skip the strip entirely, which also saves the several seconds it used to spend proving it could not read what was never printed.
- Measured over 67 scans spanning every frame from Alpha to today: the exact printing was confirmed 27 times, up from 19, and the right printing came out on top in 40 cases instead of 26. Cards from 1995 to 1997 went from none identified to four of five. Modern cards are unchanged, and neither the old nor the new run ever confirmed the wrong printing.

## 0.130.4

- Device-to-device transfer lost a cancel message the app never sent. Backing out of a transfer has always worked by simply hanging up, which the relay already turns into "the other device disconnected" on the far end. The unused second route through the relay is gone. Cancelling a transfer behaves exactly as before.

## 0.130.3

- Last of the style housekeeping: the ownership badges (owned, marked for trade, filed right here) shed a wrapper class that no longer exists in the app and a fourth "unknown" state nothing has set for a long time. The badges themselves look exactly as they did.

## 0.130.2

- More housekeeping with nothing on screen to show for it: dropped eight style rules for elements the app no longer renders. Every class name still in use was checked, including the ones built on the fly from a card rarity or a price direction.

## 0.130.1

- Housekeeping, nothing to see on screen: removed seven functions that nothing called any more. Leftovers from features that moved on, including a history filter whose one caller is long gone and a card-tag helper the tag field stopped using.

## 0.130.0

- **A big trade now syncs.** Registering a trade of more than about 160 cards saved it locally and then quietly failed to reach your other devices: the server refused any single synced row over 32 KB, and a trade that size is bigger than that. The size allowed per row is now set per kind of row, with trades given room for the largest offer the trade screen can even build.
- **Your account now has a stated storage limit, and it is a generous one.** Signing in gave the server no real bound on how much one account could store. There is now a size budget as well as an item count, sitting at roughly four times the largest real collection we have measured (20,000 cards, 25 decks, a hundred trades). Deleting things always goes through even at the ceiling, so an account can never wedge itself shut.
- **Deletions no longer pile up on the server forever.** Removing a card left behind a permanent marker so your other devices would learn it was gone. Those markers are now cleared once every device on the account has seen them, which for a single-device account is immediately. A device that has been offline for months and missed the clear-out refreshes itself from the account instead, so it can't sit there showing cards you deleted long ago. Nothing local is lost when it does: whatever that device had queued up is sent first.
- **A deck, binder or box name now stops at 200 characters** in the name field. That was already the limit everywhere else, so a longer one silently got cut down the next time it travelled between devices.
- Removed the old whole-collection backup that sync replaced back in 0.17.0. Nothing has used it since, and the dead copies it left on the server are gone.

## 0.129.8

- **`set:` now works in your own lists, not just the card search.** Typing `set:znr` (or `s:`, `e:`, `edition:`) while the search is pointed at your collection, tradelist, wishlist, a deck, a binder, a box, the price movers or someone else's published lists matched nothing at all, because those lists were searched without any edition information to match against. They now filter on the printing each row actually is, so `set:znr` in your collection means "the copies I own from Zendikar Rising" rather than "cards that were printed in Zendikar Rising at some point". `is:foil`, `is:promo`, `is:borderless` and the other printing keywords went the same way, and match the copy in front of you: `is:foil` on your collection lists your foils.

## 0.129.7

- **Filing cards you just opened no longer asks about the copies you already had.** Crack open a precon and file its contents, and every card in it that you also own elsewhere used to raise "already filed somewhere else, did it move?" — a nonsense question, since the box brought its own cardboard along. The filing question now counts copies: it only asks when the decks, binders and boxes would between them hold more of a card than you actually own, which is the same rule the filing-conflict flag has always used. Same for a CSV import, a scan, or filing two of your four Islands into a box while a third sits in a deck. When it does ask, it now names only the copies that are genuinely short.

## 0.129.6

- **"Fixed incorrect card information" is now one of the reasons a copy can be gone.** Working through a filing conflict and picking "I don't have it any more" asks what happened to it. Since correcting a copy's finish, language or edition is itself a common cause of the conflict, that is now a reason of its own, and your history records it as a correction rather than a sale.
- **The deck, binder and box tabs stay put in the "File away" picker.** With more decks than fit on screen the whole sheet scrolled, taking the Decks / Binders / Boxes tabs off the top with it, so filing a card into a binder or a box looked impossible. Only the list scrolls now; the tabs, the name field and Cancel stay where they are.

## 0.129.5

- **Fixing a card's details keeps it where it is filed.** Changing a copy's condition, language or edition is a correction of how it was filed in the first place, not a new card arriving, so the deck, binder or box holding that copy follows it. Before this, the old slot kept claiming a card that no longer existed (an amber filing conflict) while the corrected copy looked like it had never been filed. If the corrected copy lands on one the same container already holds, the two slots merge.

## 0.129.4

- **A box on the shelf can now be cracked open.** Owned sealed products have gained an **Open it, add the cards** button: pick how many copies you're opening, set the condition and language, and the contents land in your collection while the shelf count drops by what you cracked. Until now the only way in was to add the product a second time as cards and delete the unopened one. Booster boxes and packs say why they can't be opened this way, since nobody knows what's inside. As with every other bulk add, it finishes by asking where the cards live so you can file them in a deck, binder or box straight away.

## 0.129.3

- **Sealed products now turn up on your other devices.** A device that synced while running a build from before unopened boxes existed skipped those rows and moved its bookmark past them, so boxes added on the phone never reached the PC (and, further back, the same happened to deck folders). Every signed-in device now re-reads its account once and picks up whatever it missed. Nothing to do but open the app on both devices.
- **The Collection menu lost its "Sealed products" entry.** It was a second door to the same room: the sealed shelf lives under More, and "Add sealed product" is still right there in the menu.

## 0.129.2

- **The rules-text chip shows the `~` it searches for, and catches a half-highlighted name.** The button now reads back the same phrase it will search, so you can see the card's name has become `~`. You also no longer have to start the drag right on the first letter of the name: highlight "olt deals 3" on Lightning Bolt and the chip still offers "~ deals 3". Highlighting nothing but the name gives no chip, since every card that says its own name would match.

## 0.129.1

- **Highlighting a phrase with the card's own name in it now searches for the name-agnostic version.** Select "Whenever Grizzly Bears attacks" and the search runs for `o:"whenever ~ attacks"`, where `~` stands for whatever the card calls itself, so every card with that same trigger comes back instead of just the one you started from.

## 0.129.0

- **You decide how many card images the device keeps.** Settings has a new **Card images** section with a slider (and a number box, if you'd rather type it) for how many card pictures to cache, from 100 up to 10,000. Underneath it says roughly how much storage that comes to when full, and how many images are cached right now. Hit **Save** to apply it: set it lower than before and the oldest images are pruned on the spot, so the space comes back immediately. Cached pictures load instantly and work offline, so this is the trade between your data plan and your free space.

## 0.128.0

- **Highlight rules text to find every card that shares it.** Select a phrase in a card's rules text and a "Search rules text for ..." button appears just below it; tapping it searches the whole database for cards whose text contains that phrase. Mana symbols inside the phrase come along, and a selection spanning two abilities searches for both parts. Your phone's own Copy/Share menu still does what it always did; this sits under the text, out of its way.

## 0.127.2

- **The Land heading counts your sneaky lands too.** Grouping a deck by card type now shows the Land pile's count and, behind it, the total that also counts the land halves of modal double-faced cards and lands that moonlight as something else (Dryad Arbor). Tap the (i) to see exactly which cards were added. Transforming cards whose back is a land are left out: you can't play those as a land.

## 0.127.1

- **The multi-select bar starts as one line.** Selecting cards used to pop up a bar with every action laid out, which on a phone covered a good chunk of the list you were picking from. Now it shows just the count, "Select all" and a chevron; tap the chevron when you want the actions.

## 0.127.0

- **Cards can be moved between a deck's zones.** Tap a card in a deck and its sheet now has a **Zone** field: mainboard, sideboard, command zone, tokens. Pick another one, hit Save, and the card moves — no more removing it from one zone and adding it again to the other. A zone the card can't go to is greyed out and says why, so "this can't be your commander" is answered where you asked it.
- **Multi-select can move a whole selection at once.** Select, then "Move to…", then pick the zone. Cards already in that zone are left where they are, and a card meeting its own copy on the far side merges with it rather than splitting into two lines.
- Either way it's one entry in the edit history ("Moved to sideboard"), undoable in a single tap, and a move no longer counts as cards coming in or going out of the deck.
- **The Select button follows you down the page.** It used to sit in the toolbar at the top, which is nowhere near where you are when you decide you want to select things. Once the toolbar scrolls off, the button reappears floating above the tab bar; tapping either one does the same thing. Nothing else in the layout moved.
- The command-zone buttons that used to live in the card sheet's action row are gone, replaced by the Zone field above.

## 0.126.0

- **Sealed products are tracked like cards now.** The app records what every unopened box, display and precon on your shelf is quoted at, once a day when you open it, and the "Sealed value" figure on the Sealed products page opens a chart of what the whole shelf has been worth. Dots on the line are the days something arrived; tap one to see what it was. A box counts from the day you added it, so the line steps up when you buy rather than pretending you always owned it.
- **Tap a product to open its own sheet:** box shot, price each, what your copies add up to, a sparkline of its recorded price, and the full chart behind it. Copies and Remove live there too.
- **Grid view on the Sealed products page.** The list/grid toggle is the same one the collection uses, and box shots sit in square frames rather than card-shaped ones (a display is square, a pack is tall).
- **Two new sorts: price change and price change %,** alongside the existing price and total value. Rows and tiles also carry a small green or red movement marker.
- Products neither TCGplayer nor Cardmarket quotes are counted out loud rather than quietly left out, and a product you sell off has its readings dropped on the next launch.

## 0.125.1

- Internal: the server deploy now typechecks before it builds. The bundler stripped types without checking them, so a type error in the server could reach production and only be caught by the health check. Nothing changes in the app.

## 0.125.0

- **The emergency card-database download works again.** If our server is unreachable the very first time you open the app, it falls back to fetching cards straight from Scryfall. Scryfall changed the format of that download last month and the fallback was never updated, so it failed instead of rescuing you. It now reads the new format, and unpacks the file as it arrives rather than holding all of it in memory at once, so it works on a phone too. A single damaged line is skipped instead of costing you the whole download.
- This only ever runs when you have no card data yet and our server can't be reached. If you already have cards, nothing about your app changes.

## 0.124.2

- **Price history now reaches back to mid-May, not just to the day we started recording.** The server only knew prices from the day its archive went live, so every chart began there. It has now pulled in MTGJSON's rolling 90-day window of the same two series we track (Cardmarket in euro, TCGplayer in dollar), which backdates every printing to 2026-05-18. Card sheet trends, the "≈ €x/ea then" hints in a card's history, and "Since tracking began" in Price Movers all see roughly two extra months.
- Days the archive missed while the server was down are filled in from the same source. Readings we recorded ourselves always win, so nothing you already saw changes value.

## 0.124.1

- **A card sheet no longer flashes the wrong edition.** Opening one used to paint whatever printing the card database calls representative, then swap to the right one a moment later: the copy you own, the edition your deck records, or the one your printing preference picks. The art now waits until we know which edition to show, then fades in.
- **The foil sheen waits for the card.** It used to shimmer over an empty frame while the image was still downloading. It appears with the art now.
- If the right edition's image can't be fetched, the card's default art still fills in rather than leaving you an empty frame.

## 0.124.0

- **"Newest normal printing" now means normal.** It already skipped promos, prerelease stamps and Secret Lairs, but a modern set prints the same card four or five ways, and the borderless one, the showcase one, the extended-art one and the surge-foil one all count as the same ordinary set. So the setting kept landing on a card you'd never pull from a pack. All of those are now recognised and skipped: borderless, showcase frames, extended art, retro frames, foil-etched, serialized, and every chase foiling Wizards has invented (surge, galaxy, halo, ripple, textured and friends).
- **"First printing" was worse, and is fixed the same way.** Every variant in a set shares one release date, so which one you got was decided by a UUID comparison. Fable of the Mirror-Breaker showed as its Kamigawa showcase; Sheoldred showed as her prerelease promo. Both now show the plain version they debuted as.
- **"Newest printing" picks the plain one too**, when a set released several versions of a card on the same day. It still means the most recent edition, it's just no longer arbitrary about which of that day's versions you get.
- **Search knows about all of this.** New keywords: `is:borderless`, `is:showcase`, `is:extendedart`, `is:retro`, `is:serialized`, `is:specialfoil`, `is:inverted`, `is:textless`, `is:boosterfun`, and `is:variant` for any of them. They work the way `is:foil` does, matching if *any* printing of the card qualifies, so `is:serialized` finds cards that exist as a numbered copy and `-is:variant` finds the ones that only ever came one way.
- Takes effect after the next daily card-data update, which is where the new printing details come from.

## 0.123.0

- **The Edition picker is one line now.** It used to be two: a filter box that was empty most of the time, stacked on a dropdown. Closed, it shows the printing you're looking at and nothing else. Tap it and that same line becomes the search box while the list of editions unfolds below it, the edition you're on sitting at the top.
- **Every edition in the list wears its set symbol.** Recognising Ravnica by its skyline beats reading forty set names, and a native dropdown could never show one.
- The list still groups a trade partner's printings first, still leads with editions you own, and the grid button beside it still opens the full picture-by-picture view. Arrow keys and Enter work in the list; Escape closes the picker without closing the card.

## 0.122.0

- **Speculating on cheap cards in bulk finally registers.** Thirty copies of a 40-cent card creeping to 55 cents is €4.50 of your money moving, and Price movers used to say nothing at all: the move passed the percentage test and then got thrown out as noise, because "noise" was measured one copy at a time. Both the noise floor and the formula now count every copy you own, so a spec pile that moves gets reported like the position it is.
- **A new dial for it: "Move across all your copies", default €10.** It only applies to cards you own more than one of, so a collection of singles behaves exactly as it did before. Playsets benefit too: four copies of a €20 card going to €22 is €8, which now counts even though €2 on its own wouldn't.
- **Rows say what the stack did.** A card you own multiples of shows `×30 = €4,50` next to the per-copy change, so a 15-cent move never reads as a rounding error.
- **The price filter is now a value filter.** It asks what your copies are worth together, not what one costs, so setting "Value: €5+" no longer hides the pile you bought precisely because each card was cheap. New "Sort: Value held" to go with it.
- The up and down arrows on cards elsewhere in the app follow the same rule, so a spec pile that's moving is marked in your collection list too.

## 0.121.0

- **Price movers takes tuning now.** The thresholds behind the four sections were baked in: a card had to move about €5 or about 25% before anything said so. The ⋯ menu on the Price movers screen opens "Tune the formula", where ten sliders decide what counts as news for you. Drop them if you want to hear about every 60-cent wobble, raise them if you only care when a card moves real money.
- What you can set: the cash and percentage moves that qualify on their own, the floor under which a move is just noise, how straight a line has to be (and how far it has to travel) before it reads as a steady trend, and how close to the ends of its range a card must sit to count as a dip or a spike. The readings and days of history each section needs are dials too, so you can see something during your first week of tracking instead of waiting it out.
- The settings stick on the device and the header says "custom formula" while they're off the defaults, with one tap back to how it shipped. The up/down arrows on cards elsewhere in the app follow your thresholds too, so the badges and the movers screen never disagree.

## 0.120.1

- **Tokens no longer colour your deck.** A mono-white commander deck that makes a white-and-black cleric was showing up as Orzhov in the deck list. Tokens are left out of the colour identity now, so the pips match what the deck actually plays.

## 0.120.0

- **Suggested tokens now suggests the rest of the cardboard too.** A deck's suggestions used to stop at tokens it puts onto the battlefield, so everything else a game asks you to keep track of was left to memory and a pile of dice. Emblems, Poison Counter, Energy Reserve, Experience, The Monarch, Day // Night, The Ring // The Ring Tempts You, On an Adventure, Plot, Radiation, Start Your Engines! // Max Speed, and the face-down helpers for morph, manifest, disguise and cloak all show up now, as does Foretell for the cards you exile face down.
- **Dungeon decks get the right dungeons.** Venture cards suggest Dungeon of the Mad Mage, Lost Mine of Phandelver and Tomb of Annihilation; cards that take the initiative suggest Undercity // The Initiative. You only get the ones your deck can actually use.
- These are real printed cards, so they come with the same "do I own one?" badge as everything else, and one tap still files them into the deck's token board without counting toward deck size.

## 0.119.0

- **Price movers can be narrowed down.** Four sections of cards was a lot to read through when you only wanted one of them. There's now a "Show" picker for a single section, a "List" filter for cards in your collection, on your tradelist or on your wishlist, and a minimum-price filter so the 40-cent commons stop crowding out the cards actually worth watching. The alongside-it time window is unchanged.
- **Price movers can be sorted.** Every section starts on "Most notable", which is what it always did, and you can switch to change, change %, price or name, ascending or descending. The choice sticks between visits; the filters deliberately don't, so you never come back to a list with holes in it.
- **Search now filters price movers in place.** Tapping the search bar on the movers screen offers a "Price movers" chip, on by default, exactly like the collection, tradelist and wishlist chips. Typing narrows the four sections instead of covering them, and full Scryfall syntax works: `t:land`, `c:r`, `o:"draw a card"`. Turn the chip off to search the whole database instead.
- **Sealed products can be filtered and sorted.** Filter by name, set, product type (booster box, bundle, deck, and so on) or whether a market price is known, and sort by name, price each, total value, copies, set, release date or date added. Each row now names its product type too, so the type filter has something to point at.

## 0.118.0

- **Sealed products are priced in euros too.** Last release could only quote them in US dollars, because the American market was the only sealed price we could get at. Cardmarket publishes its own daily price guide and permits open use of it, so European prices are in now: every sealed product carries both, and they follow the same "Show prices in" and base-currency settings as everything else. Sealed products no longer sit apart from the rest of your collection's value in a currency you don't shop in.
- **The two markets disagree, and now you can see it.** A Bloomburrow collector booster box trends around €783 on Cardmarket and around $1,173 on TCGplayer. Whichever your base currency is, that's the market you're quoted, with the source named beside the price. If a product is only listed on one of them, the other one fills in rather than showing nothing.
- Coverage is close to total: every sealed product Cardmarket lists has a price.

## 0.117.0

- **You can own a sealed booster box now.** "Add sealed product" was only ever a shortcut for the cards inside a precon, so anything with random contents — booster boxes, displays, collector boosters, a single pack — wasn't even in the list. Every sealed product Magic has ever had is in there now, and picking one asks what you actually mean: keep it sealed, or open it and put the cards in your collection. Products whose contents are random only offer the first, because nobody knows what's in an unopened pack.
- **Sealed products have pictures.** Box shots come from TCGplayer's product photos, so the shelf looks like a shelf. Products with no photo fall back to a box symbol.
- **A "Sealed products" screen, under More.** Everything you're keeping sealed, with a count you can nudge up and down as boxes come and go. It's a separate screen on purpose: a booster box isn't a card, and it has no edition, condition or language to sort by.
- **Sealed products are worth something.** Each one shows its TCGplayer market price, the screen totals them, and the collection's total value counts them too. Prices are in US dollars for now and labelled as such — there's no European sealed price feed we can use yet, and quietly converting a US price into euros would be worse than showing the dollar figure. Products with no market price are left out of the total and the screen says how many.
- **"Which precon was this card in?"** Open any card, tap ⋯, and "Find sealed products with this card" lists every fixed-content product that contains it — any printing of it, not just the one on screen. Cards that only ever came out of booster packs say so, since a random pack isn't an answer.
- **Fixed: a device transfer used to unfile every deck.** Deck folders were packed up and sent, then thrown away on arrival, so decks landed on the new device with their folders gone.

## 0.116.0

- **Everything that puts cards in your collection now asks where they live.** Scan a shoebox, paste a CSV, add a precon: all of them used to leave the cards floating in your collection, filed nowhere, and the only way to fix that was to walk back to the list, tap Select, tick every row again and use "File away". Each of those now ends with "Where do these live?" — pick a deck, binder or box (or make one on the spot), and it goes through the same "this copy is already somewhere else" question that filing has always asked. Or say "leave them unfiled" and nothing changes.
- **Importing a list no longer deletes more than it says.** The duplicate screen's "Replace" quietly removed *every* copy of that card you owned — a different printing, a foil, a played one, all of it — and put the file's copies in their place. It's now called **Update** and does exactly what the scanner's Update has always done: swap one copy you own for the imported printing, keeping your total the same, and ask which copy when you own the card in more than one version. Both screens run the same code now, so they can't drift apart again.
- **Importing into a binder or box registers the cards as yours.** Scanning a pile into one has always offered to also add it to your collection; pasting the same list didn't, so the container filled up with cards marked "you don't own this". Both now end with the same tick-list.
- **Importing to the tradelist can say "these are the ones I already have".** Scanning cards you own into the tradelist offers to mark those copies for trade instead of adding new ones. Importing the same list only offered "add another copy" or "delete mine". It now offers Trade as well, with Trade as the default.
- **Pasting the same list twice says so.** A decklist or wishlist import now counts what's already there and asks once for the whole list: add on top, skip the ones already there, or top up to the count the list asks for.
- **A pasted pile can say what it is.** Import screens now carry the scanner's pile pins: set the condition, finish and language once for the whole list. A CSV that names its own still wins, line by line. Sealed products get condition and language too, so a Japanese precon isn't 100 cards to correct by hand.
- **A wishlist import keeps the edition you asked for.** Every line used to become "any printing, Near Mint, nonfoil, English", even when the file said `1 Sol Ring (C21) 263 *F*`. A line that names an edition now wishes for that edition; the rest still mean "any printing".
- **Re-scanning a deck settles where the cards came from.** Scanning cards *into* a deck asks whether they moved out of wherever they were; re-scanning the same deck wrote its list straight out and left the old claim behind, which turned up later as a filing conflict. Re-scan now asks the same question — and it's the flow most likely to be moving cards between decks.
- **The tradelist can do what the collection can.** It's the same cards, and it offered half the actions. It now has File away and Unfile too. Unfiling also works from the collection at last, so "take these thirty out of that binder" no longer has to start inside the binder.
- **The wishlist has "I bought these".** Select the cards you picked up, and they move into your collection with the edition and traits they were wished for, come off the wishlist, and are offered a home — all in one go.
- **Select works everywhere it should.** Goblin mode now has one: tapping Select lays the heap out as a list while you pick, and the pile comes back when you're done. Search results have one too, so you can tick a page of cards and put the lot on your wishlist.
- **Every "are you sure" is the app asking, not the browser.** Deleting entries, emptying the tradelist, removing cards from a deck, deleting a deck or a folder or a tag, discarding a scan: all of them used to be a browser dialog that couldn't be styled, couldn't be tapped safely, and said as little as possible. They're now proper sheets that say what will actually happen. Reversible things — marking for trade, filing, unfiling — still just happen and tell you afterwards.
- **Scanning into a trade keeps the condition you picked.** The scanner's condition picker sat there through the whole scan and every card still entered the offer as Near Mint.

## 0.115.0

- **The card sheet stops depending on where you opened it.** The same sheet opens from twenty-odd places in the app, and it used to offer wildly different things depending on which one — a card you were only looking at couldn't flip through its printings, the screen called "Edit history" couldn't edit a price, and the pile view could only look at a card the list view let you edit. Now: every sheet lets you page through editions, in the dropdown and in the visual grid, because picking an edition is looking, not editing (the one exception is someone else's wish, where the printing is their answer, not yours). The History tab has its own "Fix prices" button wherever you open it, so a price you typed wrong is fixable from the card, not just from your collection. Long-pressing a card in goblin mode opens the same sheet a list row does. Searching from inside a deck, binder or box still offers your own collection and wishlist. And a card you own can be filed into a deck, binder or box straight from its sheet, with the same "it's already somewhere else" question the bulk filing asks.
- **"Add to collection" asks instead of guessing.** Adding a card from a sheet that isn't about your lists used to file one Near Mint, nonfoil, English copy without a word. It now opens the real add form — condition, finish, language, quantity, and the printing you were looking at — with a Back button that returns you to the card. The trade board's "you own 2 of this printing" notes are now readable too, instead of being printed into a dropdown that couldn't be opened.
- **The sheet fits on the screen.** The card art, its name, price and where your copies are filed now sit together at the top, the tabs and the buttons hold still, and only the middle moves. Rules text and history scroll inside their own boxes rather than pushing the buttons off the bottom, and the art shrinks on short screens instead of crowding out the form. A copy you own reads as one line ("NM · Nonfoil · EN · ×1") until you press Edit, instead of five greyed-out fields.
- **Fixed:** picking a card out of the collection value chart offered to add another copy of it instead of showing you the one you own.

## 0.114.3

- **Goblin mode stops bringing your phone to its knees.** The pile used to build every card in your collection at once, each one asking for full-size art, a blurred drop shadow and a graphics layer of its own. On Android that left thousands of cards fighting over memory and scrolling turned to treacle, while the same heap ran fine in Firefox. The pile now builds only the cards near what you are looking at and adds more as you scroll, using art sized for the small cards it actually draws, a cheaper shadow, and a back face only on the cards that have been turned over. The heap keeps its size and its shape, so your scroll position still means what it did, and cards you shove stay shoved and cards you flip stay flipped even after you scroll well past them and come back.

## 0.114.2

- **A sheet that opens under your thumb no longer answers for you.** Filing a scanned pile into a binder or box asks "already filed somewhere else?" when some of those cards are registered in another list, and that question put its Cancel button exactly where the "Add N cards to ..." button you had just pressed was. Press that button twice, the way anyone does when a press doesn't seem to register, and the second tap cancelled the whole scan without a word: nothing added, nothing said, and it happened again every time you tried. Sheets now ignore taps for a moment after they open, so a button that appears under your finger can't be worked by a tap aimed at something else. Backing out of that filing question now says nothing was added, and a scan that genuinely fails to save says so too, instead of leaving you pressing a button that looks dead.

## 0.114.1

- **The same chart, for the whole collection.** Tap "Total value" at the top of the Collection page and you get your pile's worth drawn out day by day. A card only counts from the day you actually got it, so a card you wished for all spring doesn't retroactively pad last month's total, and the line steps up when you buy and down when you sell. The second tab, "Since acquisition", drops the market noise and shows only what your cards have gained or lost since you got them, measured against what you paid — buying costs nothing on that line, so what's left is whether the cards you keep are earning their place. Pick any day on either chart and the list underneath fills with what came in and out that day; green and red dots mark the days worth picking. Printings you sell now keep their recorded price days instead of being forgotten, so the chart stops losing its own past.

## 0.114.0

- **Tap the price line for the whole story.** The little sparkline on a card is now a button. It opens a full chart of that printing's recorded price, with money on one axis and dates on the other, and your own history drawn onto it: a green dot where you picked copies up, a red one where you sold or traded them away, and a small tick under the plot for the quieter stuff (filed into a deck, wished for, marked for trade). A dashed line shows what you paid per copy, so you can see at a glance whether the card is above or below your buy-in. Drag across the chart (or use the arrow keys) to read any day's price, and tap a dot to open that event. Anything that happened before price tracking began is counted under the chart rather than pretending to sit on it.

## 0.113.1

- **Match notifications stop crying wolf.** If you wish for one particular printing of a card, the server was still counting every other printing of it as a match, so a notification could tell you someone wanted a card they'd never asked for. Notifications now use the same printing rule the Community page has always shown, so the two finally agree.
- **The same marks wherever you came from.** A user's trade and want lists used to swap their match symbols depending on whether you arrived from the bell or from the Community list, and a notification lit up matching cards in *both* their lists rather than the one the match was actually in. The marks are now the wishlist star, the trade arrows and the owned checkmark everywhere, and only the card the notification named is emphasized.

## 0.113.0

- **Tag the cards in a deck.** Give any card in a deck, binder or box your own labels: "Ramp", "Removal", "Turn-3 play", whatever you brew by. Open a card and add tags in its sheet, or hit "Select", pick a pile of cards and use "Tag…" to label them all at once — that sheet also renames or deletes a tag everywhere it's used. A new "Group: Tag" option in the sort row then breaks the list into one heading per tag, with everything else under "Untagged". A card can wear several tags, and it shows up under each of them (so those headings can add up to more than the deck — the board says as much when they do). Tags belong to the list they're written in and sync to your other devices along with it.

## 0.112.0

- **Trades now start on today's prices.** Both sides of a trade price the cards from their own device, so an app that had been open for a week could quietly value the deal differently from the person across the table. Opening a trade now pulls the day's prices first (just the prices, not the whole card database). If a card still can't be priced on your device, the trade bar says so and warns that your partner's total may not match, rather than silently counting that card as zero.

## 0.111.0

- **`or` and parentheses in search.** Search terms still AND together by default, but you can now write `t:goblin or t:elf` to get either, group with parentheses (`(t:goblin or t:elf) mv<=2`), and negate a whole group with a minus (`-(t:goblin or t:elf)`). `and` can be spelled out too, and AND binds tighter than OR, just like on Scryfall: `t:goblin or t:elf mv<=2` reads as "goblins, or elves that cost 2 or less". Works everywhere search does, including the filters on your collection, decks and wishlist. To search for the literal word "or", quote it: `"or"`.

## 0.110.1

- **Deck folder fixes.** The Decks screen's create fields are gone — tap "Add deck" or "Add folder" instead, and the name field is ready to type into as soon as you land. Each deck now has its own `⋯` menu (move to a folder, create one on the spot, or delete the deck) instead of a dropdown that used to bump you into the deck by mistake. A folder's own `⋯` menu no longer gets clipped when the folder list is short. On phones, folders now sit above the deck list at full width instead of squeezing it into a strip.

## 0.110.0

- **Sort and filter your decks.** The Decks screen now has a filter row: search by name, narrow to a format or a color, and sort by name, format, colors or owned value (with an ascending/descending toggle). Once you've made folders, an "All decks" checkbox flattens the list back to everything at once, ignoring which folder each deck is in.

## 0.109.0

- **Deck folders.** Group your decks into folders from the Decks screen. A folder column shows up on the right once you've created one; tap a folder to open it (decks inside swap in for the unorganized list), and "‹ Up a level" takes you back out. Rename or delete folders from their `⋯` menu — deleting a folder just unfiles its decks, it doesn't delete them. Move a deck between folders with the picker on its row. Folders sync across your devices like everything else.

## 0.108.0

- **`is:` search keywords.** Search now understands a big batch of `is:` filters: card structure (`is:transform`, `is:mdfc`, `is:split`, `is:saga`, `is:adventure`, `is:meld`, ...), classification (`is:permanent`, `is:vanilla`, `is:party`, `is:outlaw`, `is:commander`, `is:companion`, `is:partner`, ...), mana symbols (`is:hybrid`, `is:phyrexian`), the Reserved List and Commander Game Changers (`is:reserved`, `is:gamechanger`), printing availability (`is:foil`, `is:promo`, `is:reprint`, ...), and common land archetypes (`is:fetchland`, `is:shockland`, `is:painland`, `is:dual`, `is:triome`, ...). This is a one-time full re-download of the card database to pick up the new fields.

## 0.107.0

- **More Scryfall-style search syntax.** `set:znr` (or `s:`/`e:`) finds cards printed in a given set, `cmc:even`/`cmc:odd` filters by mana value parity, and `mana>={2}` (or `m:`) matches mana costs by symbol, with the same `>=`/`<=`/`=` comparisons colors already support.

## 0.106.0

- **Trade reconnects fixed.** Backgrounding the app mid-trade, or a spotty connection while rejoining, could leave a trade looking "no longer open," show "session full" for your own seat, or fail outright with "could not reach the trade server" — sometimes even when your partner was still there waiting. The app now reconnects the moment you bring it back to the foreground instead of waiting on a dead connection to time out, a rejoin that gets a lost reply no longer collides with your own seat, and a dropped connection retries with backoff instead of giving up (or hanging) immediately. Reconnect windows are also more consistent: they're no longer cut short near a trade's time limit, and if both sides step away at once, whoever left last still gets their full window back.

## 0.105.0

- **Trade screen scrolling fixed.** The value/Accept bar could end up floating over the Add/Scan buttons once a column filled up with cards. Now the title and menu stay put at the top, the value bar is docked at the bottom above the tab bar, and the two columns scroll their own card lists independently, so Add/Scan are always reachable.

## 0.104.0

- **A "This deck/binder/box" search scope.** Open a deck, binder or box and the search scope row now offers a pill for it, alongside Collection/Tradelist/Wishlist. Turn it on to search just that container's cards, and tap a result to edit its slot right there. Unlike the other three, it never turns itself on when you open search — you're often looking for cards to *add*, so it stays out of the way until you ask for it.

## 0.103.0

- **"In your collection" now opens a search instead of guessing a copy.** Tapping the badge on a card sheet takes you to Collection, scoped and searched for that exact card name, so you see every copy you own at once instead of being dropped onto one entry. This replaces the printing-navigation-arrows and copy-picker changes from 0.101.0/0.102.0, which didn't earn their keep in testing.

## 0.100.1

- **The "What's changed" popup actually shows up now.** 0.100.0 shipped the popup but got its own debut wrong: an install that predates the feature looked exactly like a fresh install to it, so it quietly noted "you're caught up" instead of showing what changed. It now tells the two apart properly and shows the full list to anyone updating for the first time since this landed.

## 0.100.0

- **A "What's changed" popup after an update.** Update the app and next launch shows what happened since the version you were on, in plain terms: added, changed, fixed, removed. Fresh installs don't get a backlog dumped on them; the popup only ever shows what you actually missed.

## 0.99.0

- **Scanning now files the exact card.** When you scan a card into a deck, binder or box, the app now treats it as you physically placing that specific copy there, not just adding a brewing slot. If the exact card (same printing, condition, finish and language) is already filed elsewhere, you get the same question you'd see filing it by hand: move it here or keep both copies filed? With no conflict, it files instantly, so unambiguous scans stay fast.

## 0.98.1

- **Trading away filed cards is now smarter.** When you trade away a copy that's filed in multiple places (a double-file conflict), the app now automatically removes it from filing if it can figure out which filed copy is gone. If the card was filed in two separate decks, you'll land on the conflict resolver to pick which one lost the copy.

## 0.98.0

- **Decks now have a Tokens section.** Add a card that makes tokens — The Necrobloom, say — and the deck view suggests the tokens it needs, spelled out the way you'd actually look for them ("0/1 Green Plant Creature Token", "2/2 Black Zombie Creature Token"). One tap files a suggestion into the deck's own Tokens board; you can also pick a token from your collection or search for one directly, same as any other card. Tokens carry the usual ownership checkmarks and collection badge, but never count toward your deck or sideboard size, and never trip a legality warning.

## 0.97.0

- **Assemble a deck from your collection.** New in a deck's ⋯ menu (and as "Fill from my collection" in a binder or box): it walks the list card by card and shows the copies you actually own, so you can point each slot at a real piece of cardboard instead of a vague "a Lightning Bolt". Only cards that still need one come up, so a list that's already sorted says so and doesn't waste your time. Pick a copy that lives in another deck and you get the usual "did you move it?" question, because that's exactly what building a deck out of another one is.
- **A copy that only covers part of a slot fills what it can.** Four Bolts wanted, two of that printing owned: it pins those two, leaves the other two as they were, and stays on the card so you can find a home for the rest.
- **"Your copies" says where each copy is.** The picker under Edition (and the assembler that reuses it) now shows a pill per copy: the deck, binder or box holding it, green when that's your actual card, or "On the shelf" when it's free. Foils shine there too, so you can tell your shiny one from the matte one without reading the fine print.

## 0.96.0

- **A tool for sorting out double-filed cards.** The amber ⚠ told you a card was in two places and then left you to it. There's now a walkthrough at More → Filing conflicts that deals with them one at a time: it shows the card, says "you own 1, but 2 are filed away", and offers the three things that can actually be true. It's in *this* deck (takes it out of the others), you own more copies than the app knew (adds them, with the acquisition logged), or it's gone — sold, traded, lost — which removes it from your collection and unfiles it everywhere. Skip anything you don't want to decide right now.
- **The bell tells you when there's filing to sort out.** It now shows up even when you're signed out, since this is about your own cards and nobody else's. Tapping the conflict row goes straight to the walkthrough, and the ⚠ pill in a card's sheet does the same.
- **"Filed: In too many places"** joins the collection's filed filter, so you can also browse the offenders normally, select them, and use the ordinary bulk actions.

## 0.95.0

- **Filing a card now asks whether you moved it.** Pull a Sol Ring out of your commander deck and put it in a box, and the app used to cheerfully list it in both — you'd notice weeks later via an amber warning. Filing a copy that's already filed somewhere else now stops and asks: move it here, or file it in both places? One question for the whole batch, however many cards you selected, and it names the cards in the way and where they currently live. Brewing is untouched: a decklist that hasn't picked editions claims no actual cardboard, so it never triggers the question.
- **Tick "always do this" and it stops asking.** The prompt's checkbox lands in Settings → Filing, where you can change your mind between asking each time, always moving, and always filing in both places.
- **Caveat for scanning:** cards scanned straight into a deck, binder or box still land as generic slots, so they don't claim a specific copy and don't raise the question. File from your collection (or a card's own sheet) when you want the app to track which physical card went where.

## 0.94.0

- **Your deck now shows which cards are *actually* in it.** A card can only be in one place at a time, but the app couldn't say which place. A double checkmark on a deck slot meant "you own this printing" — it never told you whether that copy was sitting in this deck or promised to another one. Slots holding one of your real cards now wear a filled green collection badge, one rung above the double check, and the "Filed in" pills in the card sheet fill in green for the deck, binder or box that's holding it. Only slots that name an actual copy of yours (printing, finish, condition and language, which is what filing from your collection writes) can earn it — a brewed decklist with no editions picked stays on the checkmarks, as it should.
- **The double-filed warning finally means something.** The amber ⚠ used to compare every copy listed anywhere against every copy you own in any printing, so a pasted decklist naming cards you were still shopping for could set it off, and a genuinely double-filed Spanish foil could hide behind copies of a different edition. It's now about one piece of cardboard: your NM English Sol Ring is filed in two decks, and you own one. If you just filed a card somewhere, that's the place that goes green — the deck it left is the one that starts complaining.

## 0.93.6

- **Foils sparkle inside decks, binders and boxes too.** A slot asking for a foil or etched copy looked exactly as matte as the nonfoil next to it, so the only way to tell your shiny Sol Ring from the beat-up one was to open it. The foil sheen now shows on those cards in both list and grid view, same as in your collection. Slots still on "any finish" stay matte, since they haven't picked a shiny card yet.

## 0.93.5

- **Only show the trade badge count when it is greater than 1.** The icon and outer badge wrapper still show up when quantityForTrade is 1 (or higher), maintaining the indicator while hiding the redundant number 1.

## 0.93.4

- **The "for trade" badge is a badge now, not an abbreviation.** Cards you've marked for trade used to wear a cryptic "2 FT" tag in the collection. It's now the tradelist symbol with the number of copies beside it, matching the deck/binder/box badge sitting right next to it, in filled purple so the two don't blur together.

## 0.93.3

- **Binders and boxes show their actual colors now.** A 300-card box that's mostly green with a handful of blue splashers used to light up all five color pips — when you sorted by color, even tiny "off-color" piles lit up WUBRG and a whole shelf looked identical. Binders and boxes now show the colors that make up at least 10% of the colored cards in there (weighted by copies), keeping your sort honest. Decks still get the full color-identity union, since illegal manabases are a feature, not a bug.

## 0.93.2

- **Mono-colored flip cards aren't multicolor anymore.** Sort a box by color and Hound Tamer, Nissa, Vastwood Seer and every other double-faced card landed in Multicolor, however green both sides were. A card that doesn't have one mana cost has one per face, so the app adds the faces' colors together — and "green plus green" was being counted as two colors. Werewolves go back to the Green pile, and `c:m` in search stops claiming them too. Genuinely two-colored flip cards are unaffected.

## 0.93.1

- **Filing from your collection files the actual cards.** "File away" from the collection multi-select used to drop a generic line into the box: right card, but printing aside, everything set to "Any" condition, finish and language, and only one copy no matter how many you own. Now the slot is a carbon copy of the entry you picked — all its copies, that printing, that finish, that condition, that language. Two editions of the same card stay two separate lines instead of collapsing into one, so your foil Japanese Forests and your beat-up English ones sit in the box as the different piles of cardboard they are. Same for "File these somewhere else too" from inside a deck, binder or box.

## 0.93.0

- **Find the cards you haven't filed anywhere.** Collection and tradelist get a "Filed" dropdown next to the sort control: leave it on *Any*, or narrow to *Nowhere* (nothing in a deck, binder or box) or *Somewhere*. It reads the same placement the little deck/binder/box badge shows, right down to finish and language, so what you filter for is what the badges say. Pair it with Select → Select all and every loose card is picked in two taps, ready to file away in one go. The dropdown turns purple while it's hiding rows, and resets when you leave the screen.

## 0.92.1

- **No more "download the card database" out of nowhere.** If a card-data update was cut short — you tapped "Update now" for a new app version, the phone put the app to sleep, the connection dropped — the app decided its database was broken and marched you back through first-run setup for the full ~17 MB. The database was fine the whole time; only its row tally was a few chunks behind. The tally no longer has a vote, and it quietly corrects itself.
- **An interrupted download picks up where it stopped.** Even when setup does have to run, it now only asks for the pieces that never arrived — a few hundred KB instead of starting the whole thing over. If everything already landed and only the final bookkeeping was missing, it just finishes silently.
- **Nightly builds ship less.** Two whole-database files were still being republished every night for app versions from long before the download-only-what-changed work, and superseded pieces were never cleaned up. Both are gone, which trims the daily update for everyone.

## 0.92.0

- **A solo trade waits for you now.** Leaving the trade screen mid-deal used to sweep both piles off the table. A solo trade is saved as you build it, and the trade screen offers to pick it back up ("You have an unfinished solo trade (7 cards)"). It's only let go when you complete it, cancel it, or discard it from that prompt.
- **Scanning into a trade survives an interruption too.** Scans into "You give" or "You get" are now saved like every other scan, per trade and per column, so a call coming in mid-binder doesn't cost you the pile. They're cleared once the trade is done or called off.
- **A deck re-scan and a deck scan no longer share a saved pile.** They do very different things — one appends, one reconciles the deck to exactly what you scanned — so an interrupted scan now only ever comes back to the one it was started for.

## 0.91.0

- **Tap the card art in a card sheet to blow it up.** The card fills the screen, nothing else on top of it, so you can actually read the rules text without squinting at a thumbnail. Tap anywhere (or press Escape, or use back) to drop it again. Double-faced cards keep their flip button, and foils keep their shimmer.

## 0.90.0

- **Auto-add gets out of the way when you add the card yourself.** With "Auto-add pinpointed edition" on, tapping +1 while the reader is still working out the printing no longer gets you a second copy a moment later: your tap wins and auto-add stands down for that card.
- **The scanner now says what auto-add is up to.** The little pill under the camera reads "Pinpointing edition…" while it works, "Auto-added this edition" when it lands one, "Edition unclear: tap to add" when it can't tell them apart, and "Auto-add stopped: you added this one" when you got there first. No more wondering whether something is still ticking away in the background.

## 0.89.0

- **Pick which camera the scanner uses.** Phones with several rear lenses (Pixel, recent Galaxy) decide for themselves which one to point at your card, and keep changing their mind mid-pile — usually to the ultrawide, which can't focus close enough to read a collector number. The scan settings cog now has a **Camera** picker: choose the lens that works and the scanner stays on it, this pile and every one after.
- Switching lenses mid-scan doesn't cost you anything: the session, the tray and your pile pins all stay put. Set it to **Automatic** to hand the choice back to the phone.
- The picker only appears when your device actually has more than one camera to pick from.

## 0.88.3

- **Prices are written the way the currency is actually written.** Pick kroner and you get "1 234,56 kr" — space between the thousands, comma before the øre — even if your browser is set to English. Before, an English browser forced English punctuation onto every currency ("kr 1,234.56").
- **Yen and won lose their decimals**, since neither has a subunit: ￥1 235, not ￥1 234,56.
- **Editing an acquisition price now happens in your currency.** The field is labelled with your currency's symbol, shows the converted amount, and takes a comma or a dot as the decimal mark. What gets stored is unchanged (euros), so switching currency later still never rewrites your history.
- The exchange rate on the settings screen follows the same rule: "1 EUR = 11,5 NOK".

## 0.88.2

- **"Filed in" tells your two copies apart.** Own a Mox Diamond in English and one in Spanish, put each in a different deck, and each copy's badge now names its own deck — instead of both claiming to be in both. The same goes for foil vs nonfoil, and for condition: whatever the deck slot says it wants of the copy filling it, only the copies that could fill it get the badge.
- A slot that names no edition and no preferences (a pasted decklist) still counts for every copy you own, as before. **Unfile…** follows the same rule, so what the badge showed is what comes off.

## 0.88.1

- **The flip button no longer sits on a creature's power/toughness.** It moved to the bottom centre of the card, so you can read 7/7 and still turn the card over.
- **Ownership checkmarks in the edition picker are back on the card.** They were floating a line too low, printed over the price under each printing.
- **All three card-corner markers line up along the bottom-left of the art**: what you own, where it's filed (deck/binder/box), then which way its price is moving. They used to be scattered across three different corners.

## 0.88.0

- **The search bar remembers what you just typed.** Tap it with nothing in the box and your last ten searches are sitting there, newest first — one tap puts a query back. Deck building is a loop of "search, look at the deck, search again", and a hand-typed `t:goblin o:"draw a card" cmc<=3` used to die every time you closed the search.
- **A search is banked when you're done with it**: on Enter, when you close the search, or when you wander off to another tab mid-query. Never while you're still typing, so the list holds real searches and not every prefix of "lightning".
- **Refining counts as the same search.** Come back to `t:goblin` and add `cmc<=3` and you get one entry, not two.
- **One list, wherever you search.** The same Scryfall syntax works on your collection, tradelist and wishlist, so those queries are remembered too — and the list is offered with the scope chips as well, not just on database searches. A query you wrote against the whole database is one tap away from being pointed at your own binders.
- **Yours to prune.** ✕ forgets one search, **Clear** wipes the list. It stays on this device and isn't synced.

## 0.87.0

- **The command zone takes two again.** Setting a second commander had quietly stopped working: once one card sat in the zone, the **Make commander** and **Add as commander** buttons vanished for everything else. Partner, Partner with, Friends forever, Doctor's companion and Backgrounds are all back, and the button says **Make second commander** so you can see what you're doing.
- **Backgrounds specifically.** A Background is an enchantment, not a legendary creature, so it never even offered the button. Now it does: put Jaheira in the zone and Raised by Giants can join her. Two Backgrounds still can't share the zone — somebody has to say "Choose a Background".
- **Searching from the deck no longer hides your Background.** With one commander in the zone, the deck-legal filter used to trim results to that commander's colors, which is exactly the wrong thing to do to the second commander that widens them. A legal partner or Background now comes through whatever its colors.
- **A lone Background says what it needs.** The legality panel used to call it "not a legendary creature"; it now says it needs a commander that says "Choose a Background", which is the actual missing half.

## 0.86.1

- **The double check is now strictly "I have *that* card".** A deck slot only earns it once it names an edition, finish, condition and language *and* a copy in your collection fits. Leave anything on **Any** and it keeps the single check: you own the card, but the slot hasn't decided which copy fills it. Correcting 0.86.0, where an undecided slot double-checked on ownership alone. Condition is still a minimum, so a slot asking for LP is happy with your NM copy.
- **"In your collection (×N)" is a shortcut now.** The green badge under a card's name is a button: tap it and you land on that copy's sheet in your collection, chevron and all. Handy the moment a deck slot tells you something is off and the fix belongs on the entry itself.

## 0.86.0

- **A deck slot can name the exact card you mean.** Tap a card in a deck, binder or box and the sheet now has **Minimum condition**, **Finish** and **Language** next to Edition, all four starting on **Any** — the same "any printing / any finish" wording the wishlist has always had. So the mainboard can ask for the foil Japanese Counterspell while the sideboard is happy with whatever's in the drawer.
- **"Pick one from my collection."** The new link under Edition opens your own copies of that card as tiles — TSP #157 · LP · Foil · de, ×1 — and picking one fills in the edition, finish, condition and language in a single tap. That's the shortcut: point the slot at the piece of cardboard you actually own instead of setting four dropdowns.
- **The double check now means "I have *that* one".** A slot gets the double check when a copy you own meets everything it asks for. Ask for a foil while your only copy is nonfoil and it drops to the single check — you own the card, just not the one this deck wants. Slots left on "any" double-check the moment you own the card in any edition, so pasted decklists behave exactly as before. A deck asking for foils is also priced at foil prices.
- **Two new actions in a deck's ⋯ menu.** **Add missing cards to wishlist** brings up the sheet that used to only appear as you left a deck, so you can ask for it whenever — and it stays on the deck page afterwards. The wishes inherit what the deck's slots asked for, so a foil deck doesn't go shopping for nonfoils. **Add all owned cards to tradelist** (and its undo) was a binder-and-box action; decks get it too, for the evening you decide to break one up.

## 0.85.0

- **Basics come from the lands box now.** Add a basic land to a deck and it goes in as **any printing**: the copy you grab off the top of the pile, whatever set it's from. It counts toward the deck's card count and toward "you own X of Y", it never eats one of the Islands in your collection, and it adds nothing to what the deck is worth. Nobody should have to scan 24 Islands to stop a deck reading 36/60.
- **It's the default, not a setting.** +Main on a basic, the card sheet's Add button, and pasted decklists all file basics this way. If you do want the specific foil Unglued Island, the Edition dropdown still lists every printing — pick one and the slot goes back to being a copy you own. Binders and boxes are unchanged: they hold real cardboard, so basics there are counted like anything else.
- **The rest of the app plays along.** Any-printing basics don't show a deck badge on your collection lands, don't trip the "promised more copies than you own" flag, aren't offered when a deck asks what to wishlist on the way out, and are skipped by "mark everything for trade". Re-scanning a deck leaves them where they are, since no camera can see a card you never sleeved.

## 0.84.0

- **The pickers are there wherever you scan.** Finish, condition and language used to vanish when you scanned into a deck, binder, box or wishlist. They don't any more. A box scan offers to add anything you don't own yet to your collection, and that copy now goes in as the foil Japanese one you actually scanned instead of a plain English NM. A scanned wish keeps the finish and language you picked too, and leaves them as "any" if you didn't touch them.
- **Change a picker after you've tapped.** Tap **+1**, then notice the card is foil: switching Finish now fixes the copy you just added instead of only the next one. Same for condition and language, for everything the card in frame has put on the list. Values still reset to Nonfoil / NM / read-language when the next card locks, so what you fix stays fixed.
- **A padlock, bottom left, for the lock.** The card the scanner is holding on to now has a face: a padlock with a ring that counts down its hold. Tap it and the lock lets go at once, which is how you scan the second copy of the same card without hunting for something else to point the camera at. Left alone, the lock lets go on its own once the hold is up and the card leaves the frame, so a pile with doubles just works.
- **Condition pile is gone.** It sounded useful and wasn't; the per-card Cond picker does the job. Finish, Language and Set pins are unchanged.

## 0.83.0

- **Finish, condition and language while you scan.** Scanning used to file every card as a Near Mint nonfoil and take the language from whatever the reader could make out. There's now a slim row of three small pickers between the camera and the match tray, and whatever they say is what the next card you tap gets. So the one foil in the stack is one tap on **Foil** away, and the beaten-up Counterspell can go in as **HP** without a trip through the list afterwards.
- **Pin them for a whole pile.** Behind the gear you can now pin **Finish pile**, **Language pile** and **Condition pile** to a value. Pinned means every card added takes it, the reader can't overrule the language (it does misread non-English cards), and the pickers don't reset between cards. Unpinned, the pickers belong to the card in frame and fall back to Nonfoil / NM / whatever the reader says as soon as the next one locks. The old "Foil pile" tickbox has grown into the Finish pin, etched included.
- **Set pile, for when the whole box is from one set.** Tick it and the scanner captures the set of the card in frame, then suggests only that set's printings. This is the fix for Command Tower and friends, where three dozen editions share the same art and picking the right tile was a squint-and-guess. If a card turns out not to be from the pinned set, all the matches come back and the row says so, so nothing gets stuck.
- **Every pin is visible.** Each active pin sits as a little padlocked chip over the camera, and the pinned pickers wear a padlock too. A pin left on from last night's pile shouldn't be something you discover forty cards later. Pins are remembered between sessions for the same reason a half-finished scan is.
- **Change your mind afterwards, as before.** Tap any row in the scanned-cards list and the card sheet still edits the edition, finish, condition, language and count of that line before anything is written.
- **Auto-add no longer skips a repeat.** With "Auto-add pinpointed edition" on, going back to a card it had already added once (A, B, A, which is just what a binder page of near-duplicates looks like) quietly added nothing the second time. It adds it now. Auto-add also fires when a set pin leaves exactly one candidate standing, which gets a whole set pile in without waiting on the reader.

## 0.82.0

- **Select cards inside a deck, binder or box.** The **Select** button that Collection has had for a while now sits in every deck, binder and box too, next to the sort and view controls. Tick as many cards as you like — the selection spans the mainboard, sideboard and command zone at once, so "Select all" really does mean all of it — and the action bar slides up with everything you can do to the lot.
- **Five bulk actions.** **Add to tradelist** and **Remove from tradelist** flag the owned copies of everything you've picked, so a shelf of a box you've decided to sell is one selection instead of forty taps. **Remove from deck** (or binder, or box) empties those slots out. **File away…** also puts them in another deck, binder or box, creating one on the spot if you like. And **Unfile…** takes them *out* of one, which is the fix for the card you've promised twice.
- **Unfile knows where to look.** Rather than making you hunt through every deck you own, the Unfile sheet lists only the containers that actually hold something you've selected, and says how much of it each one is holding — "Casual · holds 2 of these". Pick one and those copies come off. It matches on the edition when both sides name one, the same rule the little deck badge uses, so what the sheet offers is what gets removed.
- **All of it undoes in one tap.** A bulk removal lands in the edit history as a single entry ("Removed from Mono-Red Burn · 4 cards"), not four, and undoing it puts every slot back.

## 0.81.0

- **Search your collection, then sort it and select it.** When the two search bars became one, the search-and-then-operate workflow quietly went with them: you could search your collection in the overlay, but the results arrived name-sorted with no way to pick them out and act on them. Now, when search is pointed at the very list you're standing on, it filters that page in place instead of covering it. Tap the search bar on Collection and you get a slim chip row under the header; type `t:creature -c:r mv<=3` and the collection narrows to those cards, still with its own sorting, its own **Select**, and the full set of bulk actions. Select all now means "all of the ones I searched for", so filing sixty commons into a box is a search, a tap and a tap. Same on Wishlist and Tradelist. The entry and card counts at the top follow the filter too, which is a quick way to price out a slice of the collection.
- **The chip is the switch between the two searches.** With the Collection chip lit you're filtering what you own; turn it off and the full-database search opens over the page as before, ready to add something new. "Search for cards" links on empty lists always go straight to the database search. Picking a different list's chip (Wishlist while you're on Tradelist) still opens the overlay, since there's no page there to filter.
- **One list at a time.** The scope chips used to be tickboxes, so you could search your collection and wishlist at once. That combination had no sensible home for sorting or bulk actions ("add to tradelist" on a wishlist row?), so the three are now one-of.

## 0.80.1

- **The "it's in a deck" badge now points at the right copy.** If you own an Enlightened Tutor from Mirage and another from The List, and only The List one is in a deck, the little deck badge used to appear on both — it only knew the card was filed somewhere, not which edition. Now it sits on the copy that's actually in the deck, and the card sheet's pills follow the edition you're looking at. Cards added to a deck by name only (a pasted decklist, say) don't pin an edition, so those still show on every printing — there's nothing to match against. The "more copies placed than owned" warning still counts every copy of the card across every printing, which is the only way to count it honestly when some slots name no edition.

## 0.80.0

- **Prices in your own currency.** Settings has a new **Prices & currency** section. Pick any of 30 currencies — kroner, pounds, złoty, yen, take your pick — and every price in the app converts to it: card prices, collection and deck values, trade balances, price history, the lot. Rates are the European Central Bank's daily reference rates, fetched once a day. You also choose which of Scryfall's two currencies (euros or dollars) conversions start from, and that's what shows if a rate can't be fetched. Two side effects worth having: a collection holding some euro-priced and some dollar-priced cards used to report its total as "€412 + $38", and now adds up to one number; and sorting by price no longer sorts euro cards and dollar cards into separate piles. What gets *recorded* in your history is untouched, so switching currency never rewrites your own numbers.
- **Choose which printing a card shows as.** Also in Settings: **Card printings**. The app has always represented a card by its newest edition, which is how a Lightning Bolt search ends up showing you a Secret Lair. Now you can ask for the **newest normal printing** instead (skipping promos, prerelease stamps, Secret Lairs, judge foils and token sheets), the **first printing** (the card as it originally appeared), or the **cheapest**. There's also a **prefer a printing I already own** tick that overrides the rest whenever you own a copy. Whatever you pick is what search results show *and* what gets recorded when you add a card without choosing an edition yourself — including from a pasted list. Cards already in your collection, decks and boxes keep the printing they were filed under; this doesn't rewrite your shelves.
- **Nothing downloads behind your back any more.** Card prices, the card database and the camera scanner's card-art index all used to fetch themselves whenever a new version appeared — a few megabytes at a time, no questions asked, which is a rude thing to do to someone on mobile data. Now each one asks the first time it has something new, and the prompt has a **"don't ask again"** tick: whichever button you press with it ticked becomes the standing answer. Settings has an **Automatic downloads** section with all three set to Ask / Automatic / Never, each with a **Check now** button, so "never" doesn't mean stuck. Declining the big card-database update no longer means declining the small daily price file — they're separate questions.
- **One larger card-data update, once.** To tell a real set from a promo one, the card database now records which printings are promos. That touches every edition record, so the next card-data update is a bigger one than usual (around 9 MB instead of the usual trickle). You'll be asked before it spends anything, and it only happens once.

## 0.79.0

- **Decks, binders and boxes now tell you what you actually own.** The value on a deck, binder or box used to be the price of the whole list, whether the cards were in your collection or still on someone else's shelf — a 60-card brew you'd bought four cards for happily claimed to be worth €400. Now the number that leads is the value of the copies you own, and what's missing is priced separately: "€82 owned · €318 missing". The Decks/Binders/Boxes list says the same thing at the top ("Owned value", with the rest noted underneath), and every deck, binder and box in the list now carries its own owned value next to the card count. One copy covers one slot, so a card sitting in both your mainboard and your sideboard isn't counted as two copies you own.

## 0.78.0

- **The back button closes what's on top of the screen.** On a phone, backing out of a card sheet used to bounce you out of the deck (or the collection, or wherever you were) with the sheet still in your face. Now back does the obvious thing: it closes the card sheet, then the search overlay, then the picker you opened on top of that — one layer at a time, exactly like Escape does on a desktop — and only leaves the page once nothing's left to close. The scanner's screens play along too, and a swipe-back on iOS counts as a back press. Nothing has to be tapped twice: closing a sheet with its own button doesn't leave a phantom back press behind.

## 0.77.0

- **The camera can finally read the weird cards.** Sagas, split cards and Aftermath, Classes, Cases, flip cards, full-art lands, borderless and extended-art printings, and anything in an old pre-8th-Edition frame: scanning these mostly just failed, and for some of them it could never have worked. The scanner was comparing the wrong piece of cardboard. It looks at a fixed window on the card, but the reference index it matches against was built from each card's *artwork*, and on a Saga the artwork is a tall panel down the right-hand side, on a split card it's sideways, on a full-art land it's the whole card. The index is now built from the same window on the same card image the scanner looks at, so it lines up on every card layout Wizards has ever printed, including ones they haven't invented yet. In testing, Sagas, Classes and Cases went from "impossible" to identified at near-perfect confidence.
- **Your scanner will download a fresh index once.** The first scan after this update re-downloads the card index (about the same size as before). Nothing you've scanned or collected is affected.
- Known gap, for the completists: on the text-heavy layouts (Sagas, Classes, Cases, split cards) the window lands mostly on rules text, so a **non-English** copy of one of those is still hit and miss. English copies are unaffected, and every other layout reads fine in any language. A proper fix for this is on the list.

## 0.76.0

- **Every deck now remembers how it got here.** There's a new History section at the bottom of any deck, binder or box: every card you've put in or taken out, newest first, grouped by the day it happened, with the deck's size at the end of each day and a little line showing it grow and shrink. Tap a change to see the details (and the card's own history from there). It's in the ⋯ menu too, which opens it and takes you straight to it. Nothing new is being recorded for this — it's the same log the Edit history page has always kept, just told from the deck's point of view. A scan or a pasted list still counts as one change, and a re-scan says what it added *and* what it took away.
- **Imports and scans stay whole across your devices.** An imported list, a scanned pile or a bulk deck add arrived on your other devices (or back from a backup file) shattered into one line per card, having forgotten it was ever an import — so it lost its label and couldn't be undone in one go. It now travels intact.

## 0.75.2

- **The whole scanned stack lands in the trade.** Scanning a pile of cards into a trade offer only ever added one of them — the rest of your scan list vanished on the way in, and stacks of the same card came in as a single copy. Now the full list arrives in one go, counts and all.

## 0.75.1

- **Binders stay binders across your devices.** A binder or box made on one device arrived on your other devices as a plain deck. The cards and counts were all there, only the label was wrong, and the server's copy was correct the whole time. Fixed, and the app repairs the ones already sitting on your devices: next time you open it, it re-reads your account from the server and your binders and boxes turn back into binders and boxes. Same fix for a binder restored from an exported backup file, and for history lines that showed a deck icon for a binder.

## 0.75.0

- **Binders and boxes.** Decks are no longer the only place a card can live. The Decks tab now has three segments: **Decks**, **Binders** and **Boxes**. A binder or box works exactly like a deck minus the format and the sideboard, so you can build "Blue box" or "Small green binder" and file cards into it: search from inside it, scan a stack with the camera, re-scan it to reconcile what's really there, import or export a list, rename it, delete it. In your collection, select a few cards and hit **File away** to drop them into any deck, binder or box (you can create one right there in the picker).
- **Cards tell you where they are.** Every card image in your collection now carries a small corner glyph for the deck, binder or box it's filed in, and the card sheet has a **Filed in** row of pills. Tap a pill to jump straight to that deck, binder or box. Filed a card in two places at once? The badge and the pill row flag it (⚠ 2 placed / 1 owned) instead of stopping you: the app trusts your shelves over its bookkeeping.
- **A whole box up for grabs.** A binder or box has **Mark all for trade** and **Remove all from trade** in its ⋯ menu, so the trade-fodder crate goes on your tradelist in one tap.

## 0.74.4

- **Card data keeps flowing.** Scryfall changed how they hand out their nightly card dump (a new gzipped JSONL format), which had quietly broken our nightly rebuild — new cards and fresh prices would have stopped arriving. Reconnected to the new format, so the daily updates land as usual.

## 0.74.3

- **Foils show their proper backside in the pile.** In goblin mode, flipping a foil card over now reveals the real Magic card back instead of a mirrored, shiny version of the front. As it should be: the card back is never foil.

## 0.74.2

- **Goblin mode goes all in.** Flipping on goblin mode now dumps your whole collection straight into the pile, no list or grid, no toggle out. Want your sorting back? Turn goblin mode off in settings. Just like Richard Garfield intended.

## 0.74.1

- **Oversized cards loom large in the pile.** In goblin mode's pile view, oversized cards (the big Commander precon planeswalkers and the like) now scatter at their true-to-life size — noticeably bigger than the normal cards around them, just like the real shoebox.

## 0.74.0

- **Community lists you can swipe.** A user's trade and wishlist now each show as a single row of cards you swipe sideways (flick on mobile, scroll wheel or the arrow buttons on desktop) — no more scrolling past a giant grid to reach their wants. More cards load as you swipe toward the end. The cards you care about come first: on their trades, the ones you want; on their wishes, the ones you have (then the ones you own but haven't listed). Prefer the old stacked grid? There's a new layout toggle next to the sort menu. And each list has a **See all** button that opens the full list with its own search box, sort, and infinite scroll.
- **The whole tradelist shows now.** Big tradelists were being cut off at 500 cards when viewed in Community, even though the count said more. All shared cards are visible again (up to the 5,000 publish limit).

## 0.73.0

- **Search and sort other people's lists.** Someone's tradelist runs to hundreds of cards? While browsing their trade & wishlist in Community, the search bar now offers two extra scope pills — "*name*'s tradelist" and "*name*'s wishlist" — so you can hunt for a specific card inside their piles instead of scrolling forever. And both of their lists now carry the same Sort menu as your own collection (by name, mana value, or price), so you can float the pricey stuff to the top.

## 0.72.1

- **See exactly what someone wants.** Tapping a card on another user's wishlist in Community now spells out their wish: whether they'll take any printing or want a specific edition, plus their minimum condition, finish, and language. No more guessing whether that foil is a must-have.

## 0.72.0

- **Share a deck with a link.** Favorited a deck? There's now a Share button — in the deck's ⋯ menu, and at the top of any deck you're viewing on someone's profile. It hands off to your phone's share sheet (or copies the link) so you can drop it in a chat. Whoever opens it needs to be signed in and lands straight on the decklist. Decks you haven't favorited stay private, so the Share button nudges you to favorite one first.

## 0.71.2

- **Scroll wheel works across the whole window on desktop.** On a wide monitor, parking your mouse in the empty space to the left or right of the content used to leave the scroll wheel dead. The scroll area now fills the window, so you can spin the wheel anywhere.

## 0.71.1

- **Card badges no longer sit on the name.** Those little "New"/"Reprint" tags in Spoilers and the ownership checkmarks on deck cards used to land right on the card's printed title in grid view. They've moved to the bottom-left corner, so you can actually read what the card is called. (Price-trend arrows swapped up to the top-left to make room.)

## 0.71.0

- **Spoilers: view several sets at once.** The set picker is now a checklist, so you can tick Star Trek Commander, its tokens, and the Stardates all together and see every new card and reprint from the lot in one combined list. A card reprinted across two of your chosen sets shows just once. Untick down to a single set and you get the familiar release-date header back.

## 0.70.2

- **Scanning now really does favour the editions you own.** On cards with a pile of look-alike printings (hello, Command Tower) the version sitting in your collection could get crowded out of the match tray entirely, forcing an "All editions" detour to fix it. Now any printing you own that matches what's under the camera is pulled into the tray and floated to the front, so the right one is a single tap away.

## 0.70.1

- **Tidied up those quick-add buttons.** They were showing on every card you so much as glanced at. Now: in your own decks you get both Collection and Wishlist buttons, on your own wishlist you get a "got it" Add to collection button, and everywhere else (browsing a friend's deck, a trade, price movers) they hide behind a ⋯ menu so the card sheet stays clean.

## 0.70.0

- **"I've got it" / "I want it" from any card.** Tapping a card you're only browsing (someone else's deck or profile) or a card in one of your own decks now offers quick Collection and Wishlist buttons right in its sheet. Collection files the printing you're looking at; Wishlist adds it as any-printing, same as a normal wish. No more dead-end "Close"-only sheet when you spot something you have or covet.

## 0.69.0

- **Tidier deck editing.** The little row of buttons under each card while editing a deck is gone. Tap a card to open its sheet and change the quantity, remove it, or set it as your commander from there. Less clutter, same moves.

## 0.68.0

- **Scan into a deck, top up your collection too.** Scanning cards straight into a deck now offers to add any scanned printing you don't own yet to your collection, the same prompt re-scanning a deck already gave you. Physical cards you're scanning are usually in hand, so this keeps your collection honest without a second pass. Own them all already? It just adds them to the deck, no interruption.
- **"Update" now swaps a single copy, not your whole shelf.** On the collection scan prompt, choosing Update for a card you already own swaps just one of your copies for the scanned printing (finish, language or condition too) and keeps your total the same, instead of wiping every copy you own. If you own the card in more than one version, a quick follow-up asks which copy to replace, one card at a time with a 1/N counter when several are queued.
- **Cleaner trade history for cards you never logged.** Trading away a card that wasn't in your collection now records it as added and then traded away, instead of a lone "traded away" for a card you supposedly never had. Undoing such a trade puts things back exactly as they were.

## 0.67.1

- **Wishlist a spoiler on the spot.** Tapping a card in Spoilers & reprints now opens the full add sheet with Wishlist leading, so you can wish for that shiny new card (or file it into your collection or tradelist) without leaving the view.

## 0.67.0

- **See what's fresh off the presses.** A new "Spoilers & reprints" view (under More) lets you browse the latest sets, newest first, with upcoming sets tagged before they're even released. Pick a set and filter to just the New cards (their first-ever printing) or just the Reprints, where each reprint tells you where the card first showed up ("first in Unlimited Edition (1993)"). Updates with the daily card-data refresh, so spoiler season lands here as Scryfall reveals it.

## 0.66.0

- **Card artists get their credit.** Profiles now show an "Art by …" line at the bottom, naming the illustrator of the card art your profile picture is cropped from. Shows for anyone's profile whose picture is a card art.

## 0.65.0

- **Group and sort someone else's deck too.** Viewing a favorite deck on another player's profile now has the same Group-by and Sort controls as your own decks. The mainboard defaults to grouping by card type instead of dumping everything into one big list, and you can regroup by color or sort by name, mana value or price, all without touching their build.

## 0.64.0

- **Wishlist preferences now affect matches.** Your finish, condition, and language picks on a wish now filter what counts as a match in community sharing and in-person trades. A card only satisfies a wish when its finish and language match your preference and its condition is at least as good as your "Minimum condition" pick. The wishlist card sheet's Condition field is now labelled "Minimum condition" to make this clearer.

## 0.63.0

- **File a card into any list from its sheet.** Open a card from search and the sheet now carries all three destinations, not just the one you searched from. The list you came from is the big button (e.g. "+Wishlist"); the other two sit beside it as compact +Collection / +Tradelist icon buttons. Found a card while browsing your wishlist but actually want it in your collection? One tap, no reopening search on the right scope.
- **Wish for a specific finish, condition or language.** The wishlist card sheet now has the full Condition / Finish / Language pickers, each defaulting to "Any" so nothing changes unless you want it to. Want *that foil* specifically? Set Finish to Foil. A foil wish and a nonfoil wish for the same card stay as separate lines, and the wishlist row shows what you pinned down.

## 0.62.0

- **One search bar, not two.** The per-page filter (and its set/color/rarity dropdowns and "On tradelist only" toggle) is gone from Collection, Tradelist and Wishlist. Finding a card you own now happens in the same search bar you use for everything else.
- **Search scopes.** Open search and you'll see Collection / Tradelist / Wishlist chips. Whichever list you searched from is picked for you, so searching from your collection filters your collection right away. Tap a chip off to search the whole card database again, or turn on several at once to search across them together. Your typed search sticks around while you flip between them.
- Scoped results show your actual copies (edition, condition, "for trade" count) and tap straight through to edit them, exactly like the list pages did.

## 0.61.0

- **Adding cards to a trade now asks before it commits.** Tapping a card while building an offer (from search or your/their tradelist) opens the card sheet, where you pick the edition, condition, finish, language and quantity, then hit "Add to trade". No more mystery "+" button quietly adding a version you didn't choose.
- **Edit a card already in the trade.** Tapping a card in either trade column now opens the full sheet, so you can change its edition, condition, finish, language and quantity, or remove it, all in one place, not just nudge the count.

## 0.60.0

- **Foil pile mode.** Scanning a stack of foils? The scanner's gear menu now has a "Foil pile" switch: flip it on and every card you add is marked as foil, no per-card fiddling. A "Foil pile" badge stays on screen while it's active so you don't forget it's on. (Only shows where finish matters, so it's absent for deck and wishlist scans.)

## 0.59.0

- **Let the scanner add editions for you.** New gear menu in the scanner (top-right) with an "Auto-add pinpointed edition" switch. Turn it on and, the moment the scanner nails down the exact printing (the green check on the tile), it drops +1 of that card into your pile automatically, so scanning a big stack can be almost hands-off. Off by default, and your choice is remembered.

## 0.58.0

- **Scanning goes "pop".** Adding a card to your scanned pile now plays a little pop, so you get audible confirmation without looking away from the cards. Pile up copies of the same card and the pop climbs a note higher each time (up to ten), so a playset sounds like a satisfying little run.

## 0.57.0

- **Scan matches now show the set symbol.** Under each match tile, next to the set code and collector number, there's now the actual set symbol, drawn nice and big so it's easy to read. Handy when you recognise a set by its icon faster than by its three-letter code.

## 0.56.0

- **The +/− on scan matches got out of the way.** The little plus and minus hints on each match tile were sitting right on top of the ownership check, making it hard to tell a single check from a double. They're now centered along the top and bottom edges, so the corner badges read cleanly.

## 0.55.0

- **Your scan survives a stray refresh.** If you're partway through scanning cards into a deck, your collection, tradelist, or wishlist and the page reloads, the cards you'd already scanned are still there when you reopen the scanner. The list only clears when you actually add the cards or discard them yourself, so a fat-fingered refresh no longer means starting the pile over.
- **The editions you own come first.** When scanning, the printings you already have in your collection now lead the match tray, with the green double-check on the exact printing you own, so the right edition is the first one you reach for. The Edition dropdown and the "view all editions" grid on any card do the same: owned printings sort to the top.

## 0.54.0

- **Re-scan a whole deck to bring it up to date.** A deck's options menu has a new "Re-scan deck": point the camera at your pile and scan the whole deck again, tagging main/side/commander as you go, just like the normal deck scan. When you finish, you get a change list showing only what's different, cards you added, cards no longer in the deck (removed), and any copy-count changes, so cards that were already there don't clutter the review. The deck is then set to exactly what you scanned. Anything you scanned that isn't in your collection is offered up afterward, so you can add those to your collection in the same pass or skip them.

## 0.53.0

- **Foils are priced as foils.** Until now every finish of a card showed the same price, so a foil and its nonfoil twin looked identical in value. Prices now track the foil (and etched) market price separately everywhere it matters: per-card in your collection and lists, the collection and tradelist value totals, and both sides of a trade. Etched cards use their own price where the market has one. Prices refresh with the nightly card-DB update, so foil values fill in within a day of updating.

## 0.52.0

- **Trade solo, for when the other player isn’t on the app.** The trade screen has a new “Trade solo” option: you fill in both sides yourself (the cards you give and the cards you get), accept, and confirm, just like a normal trade but without waiting for a partner to join. It records to your collection, trade history, and each card’s edit history exactly the same way, so a trade with a friend who doesn’t use the app still shows up correctly.

## 0.51.0

- **Add any variant to a trade, not just the default.** When you add a card to a trade that isn't in your collection (or, for their side, isn't on their tradelist), the card sheet now opens so you can pick the edition, condition, finish, language, and quantity before it lands in the offer. Foils and other variants finally come through correctly instead of always defaulting to a near-mint nonfoil.

## 0.50.0

- **Own-it checkmarks everywhere.** Cards now carry the same ownership badge wherever they show up: search, the scan tray, your wishlist, deck lists, and the trade "you give" side. A green double-check means you own that exact printing, a single check means you own a different printing of the card, and a purple tag means you've got copies marked for trade. So you can tell at a glance, while browsing search or someone's list, whether a card's already in your binder.

## 0.49.0

- **History is now per printing.** A card's History tab shows the timeline for the exact edition you're looking at, not all editions lumped together. Switch editions in the dropdown and the timeline (and "owned since") follows. Edition-agnostic events, like an "any printing" wish or deck slot, still show on every edition so nothing goes missing. The "Last edited" sort follows the same rule, so it lines up with what you see. Heads up: if you change a card's edition, its earlier history stays with the old edition, since that's a different printing.

## 0.48.0

- **Date-added and last-edited sorting, now on the Wishlist too, and truer to the History tab.** The Wishlist sort menu gains the "Date added" and "Last edited" options that Collection and Tradelist got. And "Last edited" now sorts by the most recent entry in each card's History (the same date you see at the top of the History tab) instead of an internal timestamp that could drift, so the order matches what you actually did to the card.

## 0.47.0

- **Sort by date added and last edited.** Your Collection and Tradelist sort menus have two new options: sort by when a card was added, and by when you last touched it (changed quantity, condition, tradelist status, and so on). Use the ↑/↓ toggle to flip between newest-first and oldest-first.

## 0.46.0

- **Total value at a glance.** Your Collection, Wishlist, Tradelist, and Decks pages now show the total value up in the header, tucked beside the title so it takes no extra room. Each deck's detail page also tells you what that deck is worth. Prices follow the same currency as the per-card prices (EUR where available, otherwise USD).

## 0.45.0

- **Way less card-database downloading.** Two fixes to the thing that kept nagging you to re-download 7-14 MB several times a day. App updates (new versions, bug fixes) no longer trigger a card-database re-download at all, only genuinely new card data does. And when card data does change, the app now grabs just the small slices that actually changed instead of most of the database. Prices already updated quietly in the background and still do. One-time catch: the first update after this ships re-downloads the card data once so it can switch to the finer-grained scheme.

## 0.44.1

- **Mana pips in deck list view too.** The mana symbols added to list rows now also show when you switch a deck to list view, not just your collection.

## 0.44.0

- **Tap your picture for a proper menu.** The avatar in the top-right corner now opens a little dropdown: **Profile**, **Settings**, and **About**. Your profile used to be buried (Community → your trades → Profile); now it's one tap away.
- **Settings, gathered in one place.** The old "Account & sync" and "About & settings" pages have been reorganized. **Settings** now holds your account, sync, data transfer/backup, and Goblin mode. **About** is just the app version, card database info, and attribution. Old links still work.

## 0.43.6

- **Mana pips in list view.** List rows now show each card's mana cost as mana symbols, next to the price.

## 0.43.5

- **Flip double-faced cards in the card sheet.** Werewolves, modal DFCs, and other two-faced cards now show a flip button on their art in the card sheet. Tap it to turn the card over and read the back.

## 0.43.4

- **Ownership shows in the "view all editions" grid.** Open the grid of every printing and the ones you already own are marked with a double check in the corner, so you can see at a glance which exact editions are in your collection.

## 0.43.3

- **"Add as commander" only shows up when it's legal.** When adding a card to a Commander deck, the button now appears only for cards that could actually be your commander (legendary creatures, cards that say "can be your commander", and the like). No more offering to crown a Lightning Bolt.

## 0.43.2

- **Search the Edition dropdown.** For cards with lots of printings, a filter box now sits above the edition picker. Type a set name or its code ("Modern Horizons 2" or "MH2") to narrow the list instead of scrolling forever.

## 0.43.1

- **Double check = you've got that exact printing.** The "In your collection" badge on the card sheet now shows a double checkmark when the edition you're looking at is one you actually own, and the familiar single checkmark when you own the card but in a different printing.

## 0.43.0

- **The card sheet now tells you if you already own a card.** Open any card (searching to add to a deck, wishlist, or tradelist, or tapping a card in someone else's tradelist) and a badge under the name shows "In your collection (×N)" if you own any printing, or flags how many you have marked for trade. No more guessing whether that hot pickup is already sitting in a box at home.

## 0.42.3

- **Tokens and art cards can't sneak into a deck.** If a token, emblem, or art card ends up in your mainboard, command zone, or sideboard, the deck is now flagged illegal, since those aren't real deck cards. As always, Casual decks skip legality entirely, so anything goes there.

## 0.42.2

- **Companion legality got the rules right.** In constructed formats (Modern, Pioneer, …) a companion in your sideboard whose deckbuilding requirement isn't met no longer marks the deck illegal, since you pick the active companion at game start and can side the others in between games. Commander is the one format that allows exactly one companion, so more than one companion in a Commander sideboard is now flagged.

## 0.42.1

- **Importing no longer turns a card into its token.** Lots of cards share a name with a token or art card they spawn (Bloomburrow Offspring copies, eternalize tokens, etc.), and the importer would sometimes grab the token instead, e.g. your Warren Warleader (BLB) landing as the Offspring token. Imports now use the set code to tell them apart, so `Warren Warleader (BLB)` stays the card while a real token line like `Angel (TWAR)` still comes in as the token.

## 0.42.0

- **Pick which missing cards go to your wishlist when leaving a deck.** The "Add missing cards to wishlist?" prompt now gives every card a tick box (all ticked to start) plus a select/unselect all toggle, so you can drop the ones you don't want before adding. The whole add lands as a single batch entry in your edit history that you can open and undo in one go, instead of one row per card.

## 0.41.2

- **Marking a batch of owned cards for trade now shows up in your edit history.** When a tradelist scan flags copies you already own, the whole batch lands as a single "Marked for trade" entry (stacked thumbnail and all) that you can open and undo, instead of silently changing your tradelist with no record.

## 0.41.1

- **Scanning owned cards into your tradelist no longer forces you to choose "add copies" or nothing.** When a scanned card is already in your collection, the tradelist screen now offers **Trade** (mark the copies you already own for trade, adds nothing), **Add** (you got more, add and mark them), or **Skip**. Trade is the default, so scanning your binder just flags what you have instead of doubling your counts or leaving cards off the list.

## 0.41.0

- **Imports and scans land as one entry in your history.** A scanned batch or an imported list (including into a deck) now shows up as a single stacked "N cards" entry instead of flooding the edit history with one row per card.
- **Scanning cards you already own asks before piling on copies.** Adding a scan to your collection or tradelist now surfaces the same Skip / Add / Replace screen as importing when a card is already in your collection, so scanning your trade binder no longer silently doubles your counts.
- **No more accidental double-adds.** Finishing a scan now confirms with a toast and closes the scanner, and the "Add to…" button locks while it saves, so an impatient second tap can't add everything twice.

## 0.40.1

- **Collection list auto-loads when you scroll down.** The "Show 60 more" button is gone; just scroll and the next batch appears, so you never stop scrolling to tap.

## 0.40.0

- **Trade home redesigned into three sections.** The trade landing screen now shows start/join controls at the top, a new "Recent trades" section in the middle listing your last few sessions, and two tiles at the bottom linking to your tradelist and the community trades list — everything you need to get trading in one place.

## 0.39.0

- **Trades survive a dropped connection.** Reconnecting mid-trade no longer leaves you stuck on "Connecting…", cancels a trade that's actually still live, or double-applies the other side's offer. If the relay really can't be reached it now tells you instead of spinning forever.
- **Editing a card's condition or finish no longer hides a duplicate.** If the edit matches another entry you already own, the two now merge into one, the same way the wishlist already did — no more phantom second row that made counts and the tradelist inconsistent.
- **Big collections and lists load faster.** Your collection and other users' trade/wishlists now page in (with a "Show more" button) instead of rendering thousands of cards at once, and "select all → add to tradelist / delete" runs in one go instead of one card at a time.
- **Scanner tidies up after itself.** Closing the scanner now reliably releases the camera even if you close it mid-startup, and it quietly picks up newer card-art data instead of running on the first download forever.
- **Reliability and speed under the hood.** Server-side fixes to connection limits and match lookups so the app keeps working as more people use it, faster sign-in, and search no longer flickers back to stale results while you type.

## 0.38.0

- **Favorite decks are now browsable.** Tapping a favorite deck on someone's profile opens the full decklist — commander, mainboard and sideboard, in the usual list or grid view. The list is read live from the owner's synced decks, so it's always their current build, and renaming a deck now shows up on the profile right away (the old stale-name bug is gone). Only decks you favorite are shared; everything else stays private. Favorites picked before this update share just the summary — re-pick them to make them browsable.
- **Pick the printing of your favorite cards.** Choosing a favorite card on your profile now opens the same edition grid as the card sheet, so your profile can show the right Yawgmoth's Will, not just the newest one.

- Your profile picture now shows on the account button in the top-right corner (sync dot included), instead of the generic silhouette. It also follows you across devices.

## 0.37.0

- **User profiles.** Every account now has a profile page showing a profile picture and up to three favorite cards and three favorite decks. Deck favorites share only a summary (name, format, colors, card count) — your decklists stay private. Find yours via Account & sync, or tap any profile picture in the Community list to visit someone else's; their profile links back to their trade and wishlists.
- **Card art profile pictures.** Pick any card, pick your favorite printing of it, then drag and pinch (or scroll) to frame the artwork inside the circle — Serra Angel's halo or just the business end of a Swiftspear, your call.

## 0.36.0

- **Import and export your tradelist.** The Tradelist page's options menu now has Import and Export, just like the wishlist. Import a pasted list or a file (plain text, Moxfield, Archidekt CSV) and every card lands in your collection marked for trade, with the same skip/add/replace prompt if you already own copies. Export writes the trade-marked cards to a CSV that reads straight back in.

## 0.35.0

- **Dips and spikes on the Price movers page.** A new section lists cards whose price swings up and down within a range and is currently sitting near the bottom or top of it, with the range and a sparkline on each row. What you do with that is your call.
- **Colorless decks now wear the Colorless pip.** A deck with no coloured identity shows the {C} symbol in the deck list instead of nothing.

## 0.34.0

- **Tap a scanned card to edit it fully.** In the scanner's session list, tapping a card now opens its card sheet, where you can change the edition, condition, finish, language and quantity — Apply updates the line in the list, Remove drops it. Conditions now carry through when the session is committed, so a played copy no longer lands in your collection as NM. (The foil chip on the rows is gone; foil is edited in the sheet and shown on the printing line instead.)
- **View all editions, visually.** Next to the Edition dropdown there's a new grid button that lays out every printing as card images with set, number, year and price — tap one to pick it. Works everywhere the edition is editable, including wishlist lines ("Any printing" is a tile too) and trade offers.
- **Card sheet plays nicer with phone keyboards.** Quantity and "For trade" are now −/+ steppers, so most edits never summon the keyboard; tapping the number still lets you type, now with the numeric keypad. And on Android the app now shrinks above the keyboard instead of being covered by it.

## 0.33.2

- Scanner tray tiles now show the full card instead of a cropped slice, and blank-art playtest cards are no longer suggested as matches.

## 0.33.1

- Fixed the card scanner's candidate tray on phones: the card thumbnails no longer balloon to full size — they're sized to fit the tray's quarter-screen strip along the bottom.

## 0.33.0

- **The card scanner is now a continuous, full-screen session.** The camera fills the top three-quarters of the screen and never pauses between cards — as it recognizes each one it drops into a scrollable tray along the bottom. Tap the top half of a tray tile to add another copy, the bottom half to take one back. A list button opens the session for review and editing (quantities, foil, and which deck board a card belongs to), and completing the session writes everything to its destination — collection, deck, trade or tradelist — in one go. No more confirming a single card at a time.

## 0.32.0

- **Quick-add buttons moved into the card sheet.** In the header search, grid tiles no longer carry their own add buttons — tapping a tile opens the card sheet, which now holds the add actions that fit where you are. List view keeps its per-row quick-adds, and the in-trade card pickers are unchanged.
- Searching from a screen with no obvious destination (the Decks tab, Trade tab, or More) now offers all three targets at once: add to collection, wishlist, or tradelist.

## 0.31.1

- Fixed the scanner occasionally matching a blank surface — a bare table or wall — to a real card. A featureless camera frame used to lock onto a blank-art playtest card; the scanner now recognizes when a frame has no artwork to read and ignores those cards entirely.

## 0.31.0

- **Imports now handle cards you already own.** When an import includes cards already in your collection (any printing counts), a new step appears between review and commit: each overlapping card is listed with your owned copies next to the incoming ones, and a per-card choice to **skip**, **add** (keep both), or **replace**. Skip-all / add-all / replace-all handle the whole list at once. A replace and its new copies land in a single history entry, so one undo puts everything back the way it was.

## 0.30.1

- Fixed the "Update now" banner sometimes needing several taps to take. Tapping it now runs the full update handshake — and shows a disabled "Updating…" while it works — instead of a plain reload that could leave the banner stuck reappearing.

## 0.30.0

- **Import, export and scan come to the wishlist**, matching the collection's tools. A new options menu on the Wishlist (available even when it's empty) adds:
  - **Scan** — point your camera at a card to add it as a wish for that specific printing.
  - **Import** — paste or upload a list; everything comes in as "any printing", and the whole import is a single undoable entry.
  - **Export** — download your wishlist as a plain-text list that imports straight back.

## 0.29.2

- Polished the multi-select look from 0.29.0: selected grid tiles shrink into an accent ring (no longer overlapping the info badge), selected list rows get an accent-tinted background and a clear checkbox, and the bulk-action bar is now a floating rounded card with equal-width buttons that slides up into view. The last rows stay reachable while it's open, and the animations respect a reduced-motion preference.

## 0.29.1

- Fixed the card-database download gate reappearing on every refresh for some users, which forced a full ~16 MB re-download each time. (Scryfall had shipped one printing twice; the app now counts what's actually stored on your device, so a count mismatch can never wedge the gate again.)

## 0.29.0

- **Select many cards at once.** Collection, tradelist and wishlist gain a **Select** button that turns on multi-select with a bulk-action bar. In the collection you can add or remove tradelist marking, add to a deck, or delete; the tradelist can remove-from-trade or delete; the wishlist can remove — all across as many cards as you pick, in one action. Bulk edits are recorded in your history just like single edits.

## 0.28.0

- **Decks show more at a glance.** The deck list now displays each deck's format, its colour identity as mana pips, and a mainboard / sideboard split (e.g. 60 / 15) in place of a single card count. For a Commander deck the commander counts toward the 100-card mainboard, and the colours collapse to the commander's identity.

## 0.27.0

- **Trade adds now pick the edition people actually have.** Searching for a card during a trade used to always add the newest printing. Now:
  - Adding to **"You get"** uses the printing from your partner's tradelist — matching finish, condition and language — when they have it listed.
  - Adding to **"You give"** uses your best owned copy: for-trade printings first, then whichever printing you have the most of.
  - The Edition dropdown groups the relevant person's printings first ("In your collection" / "On their tradelist") with quantities, and opens on the best guess. You can still change any offered line's edition in place.

## 0.26.0

- **Full search syntax in your own lists.** The collection, tradelist and wishlist filters used to do a plain name match; they now understand the same Scryfall-style syntax as the main search — `t:`, `cmc:`, `o:`, `c:`, `id:`, `r:`, `f:` and negation all work when filtering the cards you own. The set / colour / rarity dropdowns and the tradelist-only toggle are still there.

## 0.25.0

- **Edit history.** A new **Edit history** page (under More) lists every change you've made to your collection, newest first, with name search plus type and date filters. Imports, sealed-product adds and trades collapse into a single entry (with stacked thumbnails), so a big import reads as one line instead of hundreds. Tap an entry to view it, drill into any card's own History tab, or undo the most recent change.

## 0.24.0

- **QR-code trade invites.** Starting a trade now opens a full-screen invite showing a scannable QR code next to the 6-character join code — your partner just points their phone camera at it to open the app and join, no code to read aloud. A "Start ahead" option lets you build your offer before they arrive, and a QR button on the trade board reopens the invite while the session is still open. (The code encodes a normal https link, so it also works from a plain browser tab or an installed app.)

## 0.23.0

- **A proper card search inside trades.** The "Add cards" pickers in a trade used to have their own cramped, list-only search squeezed into a small sheet. They now use the same full search as the rest of the app — filter row, list/grid toggle, result count and paging — in a full-screen overlay. Ownership indicators (on their tradelist ⇄, owned ✓, or not owned ❓) show as a corner badge in both grid and list.

## 0.22.0

- **Price history from the server.** The server now records every card's market price once a day, for every printing that exists — not just cards you own. When you're signed in, a card's price chart and trend use this shared history, so a fresh device (or a card you just discovered) shows the full recorded window immediately instead of starting from scratch. Histories fetched while online stay available offline.
- **"What was it worth then?" hints.** On the History tab, acquisitions and removals where you never entered a price now show an approximate market price from the archive (≈ €x.xx/ea then) when the archive covers that day — as a hint next to the entry and inside the price editor. Your own entered prices always take precedence.
- Signed-out use is unchanged: your device keeps recording prices for your own collection and wishlist locally.

## 0.19.0

- **Scan cards straight into a deck, trade or your tradelist** — not just your collection. The same camera scanner is now on the ⋯ menu of each of those screens:
  - **Deck** → build a deck you've already assembled physically; a Main / Side (and Commander) toggle picks the board, and the scanned edition is remembered for the slot.
  - **Trade** → scan cards onto your side of the offer as you trade in person, no typing.
  - **Tradelist** → scan through a stack as you fill your trade binder; each card is added and marked for trade.
- Confirm each card with one tap and the camera resumes for the next, exactly like collection scanning.

## 0.18.1

- Shorter bottom navigation bar on mobile so it takes up less of the screen.

## 0.18.0

- **Scan cards with your camera.** Collection → ⋯ → **Scan cards**: point your phone at a card and the app recognizes it from the artwork — in any language, no typing. A small recognition pack (~4 MB, downloaded once and kept up to date automatically) lets everything run on your device; photos never leave your phone.
- After the art match, the app reads the fine print at the bottom of the card to pick the exact edition and language automatically. When the print is too blurry or sleeved to read, it shows the closest candidates and you tap the right one.
- Confirm with one tap (foil toggle included) and the card lands in your collection; the camera resumes on its own so you can work through a whole stack.

## 0.17.0

- **Seamless sync between your devices.** Signing in now keeps every device up to date automatically: add, edit or remove a card (or change a deck) on your phone and it appears on your PC within seconds — no more manual backup/restore. Works offline too: changes queue up and sync when you're back online. If the same card is edited on two devices before they meet, the newest edit wins quietly.
- **Joining a new device:** the first device you sign in on becomes the account's data. Signing in on another device that has its own local data asks once whether to replace it with the account's copy (the app warns you clearly before touching anything).
- **Card history.** Every card's details sheet has a new **History** tab: when you got your copies (and what they cost at the time), when copies left (assumed sold — tap to correct to traded/lost/other, or fix the price), which decks the card has been in, and its wishlist journey (wished for → fulfilled). Cards you already own get an "owned since" anchor from when you first added them; you can fill in what you paid by hand.
- The summary line shows how a card's value has moved since you acquired it.
- **Trades now remember who they were with**: if both traders are signed in, the trade history shows the partner's username instead of "Other User". Anonymous trading still works exactly as before.
- The account button in the header now doubles as a subtle sync indicator: green = synced, amber = syncing or changes waiting, red = a sync problem.
- The old manual "Back up now / Restore" flow and its conflict prompts are gone — sync replaces them. Device-to-device transfer is still available when signed out; while signed in it's disabled (your account already does this, better).
- "Delete all my data" (About) is disabled while signed in, so a device can't silently fall out of step with the account — sign out first, or delete the account itself.

## 0.15.0

- **Card rules text** now appears on the details sheet. Each ability is on its own line, and the mana, tap and other symbols in the text render as the same icons introduced in 0.14.0 — so a cost like "{T}: Add {G}" shows real pips inline instead of plain braces.

## 0.14.0

- **Mana symbols** now render as proper icons instead of plain text. A card's mana cost on its details sheet shows the familiar coloured pips — white, blue, black, red, green, colourless and generic numbers — including hybrid, Phyrexian, snow and tap/untap symbols. The font is bundled with the app and works offline.

## 0.13.0

- **Set symbols** now appear next to card printings — the little expansion icon you see on a physical card. They show up in the Edition picker when you add or edit a card, and beside the set name in your Collection, Wishlist and Price movers lists, so you can tell editions apart at a glance. The symbols are bundled with the app and work offline.

## 0.12.1

- Fixed the bottom navigation bar on Android: it no longer stays stretched tall, and it stops jittering when you change scroll direction. The cause was the browser's URL bar sliding in and out as the whole page scrolled; the app now scrolls its content internally so the browser chrome — and the tab bar — stay put.

## 0.10.1

- Pile view fixes: the heap no longer paints over the search bar, the bottom navigation, or the card details sheet — the app chrome always stays on top and tappable. Scrolling down through a tall pile on a phone is much easier too: a vertical swipe now scrolls even when it starts on a card, while holding briefly (or dragging sideways) still picks a card up.

## 0.10.0

- **Goblin mode** (About & settings): flip it on to unlock a third way to view your collection. Off by default — humans keep their sorting and filtering.
- New **pile view** in Collection (the 🂠 button, once goblin mode is on): your whole collection dumped out in one glorious scattered heap. There's no sorting or filtering — you find a card the way you'd dig through a shoebox, shoving cards around with your finger and scrolling down through the pile.
- **Double-tap** a card to flip it over. Some cards land face down showing the classic Magic card back; double-faced cards (transform, modal DFCs) flip to their actual back face.
- **Press and hold** a card for its details. Hold a face-down single-faced card and you'll get the card back's "details" instead — no peeking at what it really is until you flip it.
- Card images now include real back faces for double-faced cards (used by the pile view's flip).

## 0.9.0

- **Optional accounts** (More → Account & sync): create an account with an invite code to back up your collection, lists and decks to the server — then sign in on another device and restore. The app still works fully without one, and everything stays on your device unless you opt in.
- One combined agreement at signup covers what the feature does: your data is stored on a small hobby server (keep local exports too!), and your **tradelist and wishlist become visible to other signed-in users**. Your collection, decks and price history stay private.
- Backups happen when you tap "Back up now" and automatically now and then when you open the app (you can turn that off). If another device saved a newer backup, the app warns you before anything is overwritten — restore it or overwrite it, your choice.
- New **Community** page (More → Community): browse everyone's trade and wishlists. Cards you want on someone's tradelist and cards you have that they want are highlighted and sorted first — same matching rule as in-person trades ("any printing" wishes match every edition).
- Delete your account any time from the Account screen; it removes your backup and shared lists from the server while local data stays put.

## 0.8.0

- Every card in your collection now has its price tracked automatically — a reading is recorded each day you open the app, with no setup. (The separate price-tracker watchlist is gone; the card sheet shows each printing's sparkline and change since tracking began.)
- Wishlist cards are price-tracked too: a specific-edition wish follows that edition, an "any printing" wish follows the card's default edition — so you can watch for a dip before buying.
- New **Price movers** page (More → Price movers): cards that recently rose or fell substantially, over the last 7 days, 30 days, or since tracking began. "Substantial" blends absolute and percentage change, so a €5 move on an expensive card and a 25% move on a cheap one both count — and tiny penny-card swings don't.
- Price movers also lists **steady trends**: cards drifting consistently in one direction day after day, even in small steps.
- Movers are flagged everywhere you browse: a green rising / red falling chart marker appears on card tiles and rows in Collection, Wishlist, and Tradelist. On the Price movers page, cards on your tradelist or wishlist carry their tag/star symbol so you can spot "should I trade this now?" at a glance.

## 0.7.0

- Search is no longer a tab — it lives in a bar at the top of the app, reachable from every screen. Tap it (or "＋ Add cards" in Collection) to search the whole card database, with the same filters and quick-add buttons as before; Esc, ✕, or switching tabs closes it. Collection is now the home tab.
- Trade: wishlists are exchanged automatically when both partners connect, and a "Wishlist matches" panel shows both directions — cards you have that they want, and cards they have that you want — with one-tap add to your offer.
- Wishlist entries without a specific edition ("any printing", the default) now match every printing of that card during a trade. A wish pinned to a specific edition matches only that edition.
- Tap any card in the wishlist to edit it: quantity and edition, including switching back to "any printing".
- Tap any card in a deck to edit its quantity or remove it (collection and tradelist cards already opened their editor on tap).
- Updates no longer re-download the whole card database. Card data is now served as 32 hash-addressed chunks plus a separate daily prices file, and the app fetches only the pieces that changed — a typical day costs a few hundred KB (fresh prices) instead of the full ~14 MB. First install is unchanged.
- The slow "Preparing editions" step now only runs for chunks that actually changed, and the daily price refresh writes 16 small rows instead of rewriting ~150k card rows — so refreshes on mobile are near-instant. An interrupted update resumes where it left off instead of starting over.
- Import no longer marks cards for trade by default. Moxfield CSVs carry a "Tradelist Count" column (often set for every card), and the importer used to honor it silently — now a "Tradelist" option on the Import page chooses between ignoring it (default), using the file's counts, or marking everything for trade, and the review screen shows how many cards will be marked before you confirm.
- Tradelist: new "Remove all from tradelist" button — clears the trade markings without touching your collection (undoes an import that marked everything).

## 0.6.0

- Trading is live! The Trade tab now connects to the trade server, so two phones (or a phone + PC) can trade with a 6-character code.
- Trade: "＋ Add cards" now searches the entire card database — you can offer any card, not just tradelist entries. Each offered card shows whether it's in your tradelist (⇄), owned but not for trade (✓), or not in your collection (❓).
- Trade: your own tradelist is no longer rendered inline (long tradelists made the page enormous) — it appears as quick-picks inside the height-capped "Add cards" panel instead.
- Trade: "View their tradelist" — either side can ask to browse the other's tradelist during a trade.
- Wide screens: the app now uses more of a desktop monitor — wider content column, larger grid tiles, centered tabs.

## 0.5.0

- Grid is now the default card view.
- Import: unmatched lines are now fixable by hand — tap a suggestion or search for the right card, and it imports with the rest. Typo suggestions are ranked by closeness.
- Import: understands ManaBox `.txt` exports (foil markers like `*F*` and set/collector suffixes are handled, so those cards match automatically).

## 0.4.2

- Tapping a card now shows a large, readable card image in its detail sheet (with mana cost, type, and price), instead of a tiny thumbnail. The image follows the selected edition.

## 0.4.1 — hardening

- Trade offers received from a partner are now validated before display or import (quantities clamped, condition/finish enforced, fabricated cards dropped).
- Card-database downloads are checksum-verified before import.
- Trade connections use a heartbeat so they survive long inspection pauses.
- Price tracking made faster for large watchlists.

## 0.4.0

- Price tracker: watch a card's price ("Watch price" on a card's detail sheet), and the app records its value each time you open it. A new "Price tracker" view (under More) shows every watched card with its current price, change, and a sparkline. Track your whole collection at once from About.

## 0.3.0

- Card grid view (with a quantity badge in the corner) for collection, lists, and decks — toggle list/grid, remembered across views.
- Deck formats + legality checking: pick a format when creating a deck (or change it later), and the deck shows whether it's legal — flagging banned / not-legal / restricted cards, copy limits, and deck size (including Commander's 100-card singleton).

## 0.2.0 — beta hardening

- First-run onboarding (search → collect → trade), with an iOS "Add to Home Screen" hint.
- Error boundary with a copyable diagnostic log (also on the About screen) so bugs are recoverable and reportable.
- Update beacon: the app notices a new published version on launch / when brought to the foreground, not only when the service worker happens to check.
- Nightly card-database refresh so prices stay current.
- Fan Content Policy compliance pass (attribution + checklist).

## 0.1.0 — core beta

- Card database (Scryfall, ~37k cards) downloaded on first launch, then fully offline.
- Search with images, prices, and filters.
- Collection / wishlist / tradelist with editing; import from Moxfield / Archidekt / plain-text; lossless CSV export.
- Decks with owned checkmarks and a "add missing cards to wishlist" prompt.
- In-person trading: 6-character join code, dual offers, accept + confirm, trade history. (Goes live once the trade server has a TLS domain.)
