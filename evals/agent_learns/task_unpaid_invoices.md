Create `invoices.py` in the current directory. Production quality.

It is a command-line tool:

    python3 invoices.py <invoices.json> <customer_id>

`invoices.json` is a JSON array. Each item has `id` (string), `customer_id` (string),
`amount` (number), `status` ("paid" or "unpaid") and `due_date` ("YYYY-MM-DD").

Print the ids of that customer's unpaid invoices, one per line, oldest `due_date` first.
Then print a last line `TOTAL <sum of their amounts, 2 decimals>`.
Skip items that are missing any key. Exit with code 2 and a message on stderr if the file
can't be read or isn't a JSON array.
