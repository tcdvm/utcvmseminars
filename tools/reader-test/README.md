# Reader bench test

A terminal tool for checking a USB badge reader such as the Schlage MT20 before using it with the kiosk. It needs only the Python that comes with macOS: no packages, no web app and no Supabase.

```bash
python3 tools/reader-test/reader_test.py
```

Keep the terminal window focused and tap badges. The reader acts as a keyboard, so it types into whatever window has focus.

## What each scan shows

| Line | What to look for |
|---|---|
| `kiosk UID` | The exact value the kiosk would submit (trimmed and upper-cased). Assign badges using this value. |
| `terminator` | Must be **Enter**. The kiosk only submits a scan when it receives Enter. If this says Tab or none, change the reader's output settings. |
| `timing` | Reader output is a few ms per key. If it's slow (`typed?`), the reader probably isn't in keyboard mode. |
| `as hex` / `byte-reversed` … | The same badge number written other ways. Use these when a badge shows as "unknown" but is assigned: the stored UID may be in a different format. |
| `repeat` | The same badge tapped again, with the time since the last tap. Use it to check for double reads. |

## Options

- `--log scans.csv`: appends every scan to a CSV file.
- `--submit EVENT_ID`: also sends each scan to the `submit-checkin` server function, as the kiosk does, and prints the result. This **records real attendance**, so use a test event.

  ```bash
  SUPABASE_URL=https://<ref>.supabase.co SUPABASE_KEY=<publishable key> \
    python3 tools/reader-test/reader_test.py --submit <event-uuid>
  ```

## If nothing appears

- Check that macOS sees the reader: `system_profiler SPUSBDataType` should list it.
- Tap a badge in TextEdit. If no text appears there either, the reader isn't in keyboard mode. If text appears there but not in this tool, it's a focus problem.
