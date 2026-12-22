"""Check how well the real local model finds subscriptions, on made-up emails (your mail isn't touched).
Run on the Mac with Ollama open: python3 mail/try_subscriptions.py"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import digest  # noqa: E402
import subscriptions as subs  # noqa: E402

SENT = "2026-12-09T09:00:00+00:00"
# (from, address, subject, text, [(name words, kind, amount, currency, cycle, next date), ...])
EMAILS = [
    ("Spotify", "no-reply@spotify.com", "Your Spotify Premium receipt",
     "Thanks for your payment.\nPremium Individual\nOrder 5521-0093\nTotal £12.99\nPaid with Visa ending 0000\n"
     "You'll be charged £12.99 every month until you cancel.", [("spotify", "receipt", 12.99, "GBP", "monthly", None)]),
    ("Apple", "no_reply@email.apple.com", "Your receipt from Apple.",
     "Receipt\nDate 9 Dec 2026\nSubscriptions\niCloud+ with 200 GB\nMonthly | Renews 9 January 2027   £2.99\n"
     "Apple Music\nIndividual (Monthly) | Renews 9 January 2027   £10.99\nTotal £13.98",
     [("icloud", "receipt", 2.99, "GBP", "monthly", "2027-01-09"), ("apple music", "receipt", 10.99, "GBP", "monthly", "2027-01-09")]),
    ("service@paypal.co.uk", "service@paypal.co.uk", "Receipt for your payment to Northlight Weather Ltd",
     "You sent an automatic payment of £4.00 GBP to Northlight Weather Ltd\nIt may take a few moments to appear.\n"
     "This is part of your monthly automatic payments to Northlight Weather. Next payment: 9 January 2027.",
     [("northlight weather", "receipt", 4.0, "GBP", "monthly", "2027-01-09")]),
    ("Fernhill Notes", "billing@fernhill.example", "Your yearly plan renews soon",
     "Hi,\nYour Fernhill Notes Pro plan renews on 3 January 2027. We'll charge your card US$48.00 for the next 12 months "
     "(that's just $4.00 a month). No action needed.", [("fernhill notes", "renewal", 48.0, "USD", "yearly", "2027-01-03")]),
    ("Lumen TV", "hello@lumen.example", "Your free trial ends in 3 days",
     "Your 30-day free trial of Lumen TV ends on 12 December 2026. After that it's £8.99 a month unless you cancel.",
     [("lumen tv", "trial", 8.99, "GBP", "monthly", "2026-12-12")]),
    ("Peak Gym", "members@peakgym.example", "Changes to your membership price",
     "From 1 February 2027 your Peak Gym monthly membership goes from £21.99 to £24.99 a month. Your Direct Debit will "
     "change by itself.", [("peak gym", "price_change", 24.99, "GBP", "monthly", None)]),
    ("Quill", "support@quill.example", "Your subscription has been cancelled",
     "We've cancelled your Quill Plus subscription. You can keep using it until 20 December 2026. You won't be charged again.",
     [("quill", "cancelled", None, None, None, None)]),
    ("Tessel Cloud", "team@tessel.example", "Welcome to your trial",
     "Your 14-day trial of Tessel Cloud Pro has started. It's free until 23 December 2026, then £6.50 per month, taken "
     "from the card you gave us.", [("tessel cloud", "trial", 6.5, "GBP", "monthly", "2026-12-23")]),
    ("Marrow Mobile", "bills@marrow.example", "Your bill is ready",
     "Your December bill for your SIM plan is £15.00. We'll take it by Direct Debit on 18 December 2026. "
     "Your plan costs £15.00 a month.", [("marrow mobile", "receipt/renewal", 15.0, "GBP", "monthly", "2026-12-18")]),
    ("Oakley Cover", "renewals@oakleycover.example", "Your contents insurance renewal",
     "Your contents insurance will renew automatically on 30 December 2026. This year's price is £84.60, paid once a year. "
     "Last year you paid £79.20.", [("oakley cover", "renewal", 84.6, "GBP", "yearly", "2026-12-30")]),
    ("Bramble Broadband", "billing@bramble.example", "Payment received, thank you",
     "We've received your payment of £32.00 for fibre broadband. Your next monthly payment of £32.00 is due on 7 January 2027.",
     [("bramble broadband", "receipt", 32.0, "GBP", "monthly", "2027-01-07")]),
    # none of these is a subscription
    ("Fable Reads", "hello@fablereads.example", "Your membership has a gift waiting",
     "Rejoin Fable Reads this week for £3.99 a month. Your old lists are still here.", []),
    ("Sketchpad", "team@sketchpad.example", "Your Sketchpad plan: what's new",
     "You're using Sketchpad Free. Go Premium for £7 a month to unlock layers and export.", []),
    ("Lumen TV", "hello@lumen.example", "We miss you! Premium is half price",
     "Come back to Lumen TV. Restart your membership by 20 December 2026 and pay £4.49 a month for 6 months, then £8.99.", []),
    ("Studio Letters", "hi@studioletters.example", "Your subscription is confirmed",
     "Thanks for signing up to Studio Letters, one essay a month. You're on the free plan. Upgrade to paid for £5 a month.", []),
    ("Corner Books", "orders@cornerbooks.example", "Your order receipt", "Order 8841\n1 x The Long Field, paperback £9.99\nPostage £2.80\nTotal £12.79", []),
    ("Tide Music", "offers@tide.example", "3 months of Premium for free",
     "Start your free trial today! Try Tide Premium free for 3 months, then £10.99 a month. Offer for new customers only.", []),
    ("Harbour Bank", "statements@harbourbank.example", "Your credit card bill is ready",
     "Your December statement is ready. Balance £312.40. Minimum payment £25.00 due 28 December 2026.", []),
    ("The Weekly Loop", "news@loop.example", "Thanks for your subscription",
     "You're on the list! The Weekly Loop lands in your inbox every Friday. It's free, and you can unsubscribe any time.", []),
    ("Cabline", "receipts@cabline.example", "Your Tuesday trip receipt", "Trip fare £14.20\nService fee £1.10\nTotal £15.30\nCharged to Visa 0000", []),
    ("Sam", "sam@friends.example", "paid you back", "Just sent £20 for dinner, thanks for booking!", []),
]


def main():
    model, status = subs.local_model()
    if model is None:
        sys.exit(status["problem"])
    right = 0
    for name, addr, subject, text, want in EMAILS:
        row = {"from_name": name, "from_addr": addr, "subject": subject, "sent_at": SENT}
        start = time.time()
        raw = model(subs.build_prompt(row, text))
        got = [(s["key"], s["kind"], s["amount"], s["currency"], s["cycle"], s["next_date"])
               for s in subs.clean(raw, subject + "\n" + text, SENT)]
        if [w[1] for w in want] == ["cancelled"]:      # only the name and the kind matter there
            got = [g[:2] for g in got]
            want = [w[:2] for w in want]
        # Extra words in a name are fine ("Marrow Mobile SIM"), as long as it says whose it is.
        ok = len(got) == len(want) and all(
            any(set(w[0].split()) <= set(g[0].split()) and g[1] in w[1] and w[2:] == g[2:] for g in got) for w in want)
        right += ok
        print("%s  %4.1fs  %s: %s" % ("ok   " if ok else "WRONG", time.time() - start, name, subject))
        if not ok:
            print("       wanted %s\n       got    %s\n       raw    %s" % (want, got, raw))
    print("%d of %d right with %s" % (right, len(EMAILS), digest.settings()["model"]))


if __name__ == "__main__":
    main()
