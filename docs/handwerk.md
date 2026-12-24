---
title: Trades and IT service providers
description: >-
  QR labels for devices and installations, handing a vault over to the customer, and several
  companies in one account – for trade businesses and IT service providers who manage their customers' logins.
---

# Trades and IT service providers { #handwerk-und-it-dienstleister }

If you set up heating systems, networks or servers for customers, you constantly deal with other
people's logins: the heating system's router, the shop's Wi-Fi, the phone system's admin account.
Kennwort helps in three places: a label on the device leads to the right entry, at the end of the
job the vault goes to the customer, and if you work for several companies, you switch between them
without signing in again.

## QR labels { #qr-etiketten }

Open an entry and choose **Label**. You see a preview with QR code and caption:

- **Caption**: At first the title of the entry, e.g. “Müller heating router”. Change it if
  the title does not belong on the device.
- **Size**: 62 × 29 mm, 89 × 36 mm or 50 × 50 mm, the usual sizes of label printers.
- **Print** opens the browser's print dialog. Only the label is printed, on one page in
  its size; choose your label printer there.

The QR code contains **only the address of the entry** in Kennwort, no password, no
username and not the caption either. If someone scans the label with a phone, Kennwort
opens; the entry is shown only after unlocking and only if the account may read it.
Whoever takes a photo of the label gets at nothing with it. The code is made on your device;
nothing goes to the server in the process.

## Several companies in one account { #mehrere-firmen-in-einem-konto }

An IT service provider looks after many companies, and a tradesperson is often also registered in
their customer's company. Under **Settings → Companies** you see all companies of your account and
switch between them with **Switch**. From desktop size with a sidebar, you can also switch at the
top of the sidebar.

This is how a company is added – always from your **own company**, the one you unlock
with:

- **Join a company**: An owner or admin of the other company invites you under
  **Members**. Paste the invitation link under **Companies** and give the company a name.
  After that the other company confirms your keys as with every new member.
- **Set up a new company**: With the server's setup code you create a company whose
  owner you are – for example for a customer you set Kennwort up for. All its members see the
  company's name and yours.

If a further company renames itself, it keeps the name you gave it in your
switcher.

You need no new passphrase and no new recovery kit for this: your account remembers the way
into each company in encrypted form and opens it for you. Each company still stays separate: its own
keys, its own vaults, its own members. The colleagues in one company do not see
which other companies you are in, and no company gets at the data of another. With
**Remove** you take a company out of your account; you are taken out of the company itself by its
owner.

Good to know:

- If you lock Kennwort, all companies are locked. After unlocking you are back in your
  own company.
- Without the server, Kennwort reads only your own company (the offline copy belongs to it).
- The browser extension knows only the account you entered in it.
- Through the identity provider (OpenID Connect) you are in one company; further companies come
  through invitations.

## Handing over to the customer { #ubergabe-an-den-kunden }

At the end of a job the logins belong to the customer. This is how you give them a vault:

1. The customer has a company of their own in Kennwort, and you are a member there and confirmed (see
   above). The customer is confirmed there too.
2. In your company, under **Team → Vaults**, choose **Hand over** at the vault and then
   the customer's company.
3. Kennwort switches to the customer's company. Choose who takes the vault over, and then
   **Hand over**.

Kennwort creates a new vault in the customer's company and encrypts every entry anew on
your device, for the customer. The customer becomes a manager of the vault; you stay with
**Edit**, for example for maintenance, but no longer manage its members. From then on the customer
decides: under the vault's **Members** they can remove you at any time. Then the vault gets
a new key, and you no longer see what the customer changes after that.

The vault in your own company stays as it was. What you knew before the handover you of course
still know – if the customer wants to be sure, they change the passwords after the handover.

How all of this is secured is described in the
[Security design](sicherheitsdesign.md#p-27-mehrere-firmen-ubergabe-an-den-kunden-und-qr-etiketten).
