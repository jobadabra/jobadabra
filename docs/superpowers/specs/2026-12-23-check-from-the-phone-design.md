# A robot check, solved by the person in the drawer

The owner said yes on 23 Dec 2026 to the app's own browser for forms with a robot check, while the computer is on (1/4 to 4/4 below). The parts for the phone and for a computer that is off are parked.
Still the owner's: the pictures before 3/4, the Safety text before 4/4, and one real check passed by their own click before any job uses it.

## What the person gets
Jobadabra fills the form. When the page asks "are you human?", the person gets one message, taps the check, and sees "Sent". They never look for a window or start the form again.

## The rules this keeps
- Only the person touches a check. Nothing of ours presses, solves or answers one.
- The browser says what it is: its own user agent (`Electron/…`), never changed. No proxy, VPN or phone network.
- The Submit gate stays as it is: one permit, one attempt per job.
- The page never moves to another browser once filling began (owner, 23 Dec 2026).
- A solved check never moves: it is valid for 5 minutes, once.

## Why today's hidden browser cannot do it
`desktop/lib/background-browser.js` starts Chrome hidden, with a control port and `--enable-automation`. Check tests 2 and 7: such a browser is marked automated and refused, also when a person clicks. Without the port, Chrome needs a visible window.

## The browser: a page inside the app's own engine
A separate process of our app holds the page off-screen. It gives us the picture and takes the person's touches directly, so there is no control port, no window and no extra download.

### Measured on this Mac, 23 Dec 2026 (Electron 44.4.5, no window shown)
| Question | Result |
|---|---|
| Our real extension fills the practice form | 5 of 5 fields, CV included, in 2 runs of 2 once the test was set up; nothing sent |
| Cloudflare's own checker, before any fill | "Success", "Diagnostics passed", no click by anyone |
| The same, right after our extension filled a form | passed, no click by anyone |
| A touch on a button in another site's frame | arrives as a real press, only when the process keeps a page's frames together |
| Size of one picture, 500 × 880 | about 28 KB |

### Not proven
- A person's tap on a check through this browser. The checker passed by itself.
- A real job site's check, and other makers (reCAPTCHA, hCaptcha).
- Windows; long forms, menus and sign-in pages in this engine.

### It always runs sandboxed
The engine's sandbox is never off for this process, whatever the app was started with: it holds a website, and without the sandbox the engine does not load the channel to our extension (measured on macOS and Linux). Where a computer refuses the sandbox, the browser does not start and the job goes on as today.

### The price of this choice
1. **Frames together.** The press reaches a check's frame only with site isolation off. So this process holds one job's page, with its own storage, no sign-ins and none of the app's data or keys.
2. **Missing browser functions.** The engine lacks `windows`, `webNavigation`, `debugger`, `action`, `permissions`, and part of `tabs`. The app supplies them. The test did this in about 40 lines; the product needs each one tested.
3. **It does not report itself as automated** (`navigator.webdriver` is false, the engine's own value, not changed by us), although our extension fills the form. The same is true today in the person's own Chrome. The owner was told this and said yes.

## What the control connection does today, and what replaces it
| Today | In the new browser |
|---|---|
| Live picture (`Page.startScreencast`) | the engine's own picture event, same channel to the drawer |
| The person's mouse, keys, paste | the engine's own input call |
| Real presses and typing for hard menus (`chrome.debugger`) | the same input call, asked by the extension; refused while a check is on the page |
| Dropdown lists, which a hidden page does not draw | read and set by the extension in the page |
| CV upload | the extension already attaches files itself |
| A file the person picks in the live view | handed to the extension, which attaches it |
| Reading and correcting answers before Send | the extension reads and writes the page |
| Resume: cookies put back, page reopened | the engine's own cookie store, then today's refill |
| Submit gate | unchanged: the extension asks the app for the permit |
| Proof that the browser is ours, stop, restart when hung | simpler: it is our own child process |
| **Lost** | the newest Chrome version: the page runs on the app's engine (152 here, 159 in the download) |

## Which jobs use it
The choice is made before the first page opens. First: jobs whose form check already saw a robot check. A check that only appears at Send is not known in advance: that job goes on as today and is counted. If the numbers hold, all jobs move and the second browser goes away.

## Nothing of ours on the page
No panel, overlay, sparkle or settings page in this browser. The extension still reads; its status shows in our own line above the picture. After Sent the phone goes back to the list with "All done".

## Picture and touches
- **Drawer:** the live view of today, fed by the new browser.
- **Phone:** one web page with the list, the live form and our status line. The page is drawn 500 wide, so it fits a phone.

## Away from home
The computer and the phone each connect to our Worker, which passes messages between them.
- One link per form, 10 minutes, single use, ended by Sent or Stop.
- Encrypted from end to end: the key is in the part of the link after `#`, which browsers do not send to a server. We pass on what we cannot read. Whoever holds the link can open the form, so it goes only to the person's own Telegram or e-mail.
- **Price:** about $0.0002 for a form open 2 minutes at 10 pictures a second (Durable Object: 120 s × 0.125 GB × $12.50 per million, plus 60 billed requests). Outgoing data is free. Prices read on 23 Dec 2026.
- Needs one new Durable Object: a new resource, so the owner's yes.

## The app closes
Today's kept form goes to Always on: answers, files and the page's address. The check does not. If our server meets it, the person is asked again.

## The computer is off
One message with one button. It opens the form live from our server's kept browser. The person taps the check.
- **Accepted:** the application is sent, the page shows "Sent".
- **Refused:** the job waits for the computer (24 hours, 7 more days with the person's consent), and later for the phone's own app.

**Say this plainly:** no browser on our servers has passed a check so far (tests 4a and 4b), and the kept one runs with a control connection. Until one passes, this message would mostly lead to "refused". So it comes last, after a measurement.

| Part | Exists | New |
|---|---|---|
| Kept form for 24 h | yes, for named test installs | open to people |
| Live page (`ready-live.html`) with a 10-minute link | yes, made for a computer | phone size, touch, "Sent" |
| E-mail to the person | yes | this message |
| Telegram to the person | only from their computer: the bot's key is kept there | a way for our server to send it |

## Would we know if it broke?
Fixed codes, counts and times only: check shown, tapped, passed, refused, given up; time from message to tap; browser did not start; a fill that found no form. One failure alerts the owner. No address, answer or picture.

## Pull requests
| | What | Needs first |
|---|---|---|
| 1/4 | App: the new browser, switched off, with our extension filling a practice form | |
| 2/4 | App: the live view's own calls on its page (picture, presses, typing, files), switched off; code presses beside another site's frame, never into or onto it, judged at each press | |
| 3/4 | App: a job stopped at a real check continues there (same row, drawer and answers); at most 3 forms open at once | picture, words, Safety line, yes |
| 4/4 | App: the default for every fill, once ~30 recorded forms fill as in the hidden Chrome; the Chrome download dropped | the comparison, yes |
| parked | Web: the relay and the phone page | new resource, /privacy, picture, yes |
| parked | App: the message with the link while the computer is on; "All done" | words, yes |
| parked | Web: the message while the computer is off | a check passed on our server, words, yes |

## Progress
- [x] The new browser proven on a practice page (proof: desktop/integration/app/page-browser.test.js)
- [x] 1/4 (switched off: nothing in the app starts it, and it opens pages of this computer only) (proof: desktop/integration/app/page-browser.test.js)
- [x] A real check on a real employer form passed in it with the live view's calls on, by itself (owner's one-minute test, 24 Dec 2026; nothing sent) (proof: none: a live trial on the owner's Mac, not a test)
- [ ] One real check passed by the owner's click
- [x] 2/4 (proof: desktop/integration/app/page-browser-live.test.js @457c4be5)
- [x] 3/4 a job held at a check moves as one copy, at most 3 (proof: desktop/integration/app/own-browser-move.test.js, desktop/test/unit/main/own-browser-mark.test.js)
- [ ] 4/4

3/4 design, 24 Dec 2026 (owner: "Yes, use the new sentence (Recommended)", "Reopen it there, filled (Recommended)"): no second owner in the store. The job is handed over with the store's existing `opened_in_window` mark and its hidden copy closed before the own copy is shown; the own browser's extension has no backgroundOwner and claims nothing. After a restart it opens there again, filled, unless Submit was pressed.

Plan changed 24 Dec 2026 by the owner's pick "New, at most 3 at once (Recommended)": the new browser becomes the default for every fill once a ~30-recorded-form comparison shows it fills like Chrome; until then only for jobs stopped at a check.
