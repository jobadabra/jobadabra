# Reliability numbers: how many applications went through with no problem of ours

Counts and fixed words only. The graph is on the owner's admin site (private repo).

## Progress
- [x] 1/3 The graph on the admin site, from data installs already send. (proof: none: the graph is in the private website repo, its PR 805)
- [x] 2/3 The app records per job what nothing said yet, on the computer only. (proof: desktop/lib/reliability-records.js @9e411ba2)
- [ ] 3/3 The app sends the counts, in the words of the /privacy paragraph the owner approved (live); nothing with Technical reports off. The admin site's alerts follow there.

## What 2/3 records (desktop/lib/reliability-records.js)
One record per job, so repeat fills count once: hand-overs that needed the person, and one flag per kind of problem. False check = we asked for a check while none that could be solved was on the page; when it cannot be told, not known. A check gone with no press or click cleared by itself. Not counted yet: edits typed straight into a Chrome tab in Standard mode.

## What 3/3 sends (desktop/lib/application-counts.js)
Per application that ends: how it was started, whether it needed the person, our problem words, filled, corrected, held, where answers came from, and what was learned about the person. Once a day: how many answers the profile holds. A field the paragraph does not name is never sent.
