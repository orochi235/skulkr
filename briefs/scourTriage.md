## Be complete

Read every listed file end to end before you finish. Report every defect you would defend to the fixer, not the most
important few: a short list from a large area means you stopped early. Don't add style notes or speculation to
lengthen it.

## For triage

This review is one of a scour's repeated reviews, and its findings go on to be fixed. Give every finding these lines
as well, after its `severity:` line:

    - fix: the files a fix would touch, comma-separated, where they differ from `where`
    - size: line | function | design — how far the fix reaches: a line or two, one function, or a change of design
    - cause: the root cause in a few words ("unclamped index", "stale cache key"), when you can see it
    - confidence: sure | likely — `sure` when you traced or ran it, `likely` when you reasoned to it
