# Host your own copy

You can have your own copy of this site, with your own accounts, online saves and campaigns, separate from the one you found. It takes about half an hour, it's free for a group of friends, and you don't need to know how to code. You need a [GitHub](https://github.com/signup) account, which hosts the site, and a [Supabase](https://supabase.com/dashboard) account, which holds the database.

Every setting that's yours is in one file, `site.config.ts`: the site's name, the database, and your own web address if you have one.

## Do you need to?

- **Without an account** you can already build characters, play from the sheet, change the rules and write homebrew. It's all saved in your browser, and you can export characters to files.
- **Your own copy without a database** lets you change the site itself: its name, its content files, anything. Do steps 1 and 2 and leave the database empty.
- **Your own copy with a database** adds accounts, characters that open on any computer, and campaigns. Do all the steps.

## Get an AI assistant to help

Paste this into Claude, ChatGPT or another assistant and it will take you through the steps below one at a time. One that can open web pages works best.

```
Help me host my own copy of a D&D character builder. I may not know how to code, so take me through it one step at a time, tell me exactly what to click, and wait for me to say it worked before going on.

The code: https://github.com/3Questionmarks/dnd-homebrew-builder
Before you start, read HOSTING.md (the full instructions) and site.config.ts (the only file I need to change) from it. If you can't open links, ask me to paste them in. Follow HOSTING.md where it differs from what you expect, and don't guess at anything it doesn't cover: tell me you're not sure.

How it fits together:
- It's a static site. A GitHub Actions workflow in the repository tests it, builds it and publishes it to GitHub Pages on every change to the main branch.
- Accounts, online saves and campaigns use a Supabase project. Its whole setup is the SQL files in supabase/migrations, run once each in name order.
- Two Supabase settings have to be changed by hand: "Confirm email" off, and a "Before User Created" hook that calls the Postgres function private.before_user_created.
- site.config.ts holds the site's name, the Supabase project URL and the publishable key.

First ask me:
1. Do I want accounts and campaigns, or only my own copy of the site with no database?
2. Do I already have GitHub and Supabase accounts?
3. What should the site be called?

Rules:
- site.config.ts is public. Only the project URL and the publishable key (sb_publishable_...) go in it. Never ask me for the secret key, the service_role key or the database password, and stop me if I'm about to paste one anywhere.
- If you can run commands or change things for me, ask before each change to my GitHub or Supabase account.
- If something fails, ask for the exact error message, and for a failed publish ask for the log from the Actions tab.
- At the end, check with me that I can create an account with my sign-up code, that a wrong code is refused, and that a character I save online opens in another browser.
```

## 1. Copy the code and turn on hosting

1. Open [the repository](https://github.com/3Questionmarks/dnd-homebrew-builder) and press **Fork**, then **Create fork**. The copy is public, which free GitHub Pages needs.
2. In your copy, open the **Actions** tab and press **I understand my workflows, go ahead and enable them**.
3. Open **Settings**, then **Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**.

## 2. Make it yours

1. In your copy, open `site.config.ts` and press the pencil to edit it.
2. Change `name` to what you want the site to be called.
3. Change both `url` and `key` under `database` to `""`. Until you do, your copy uses the database of the site you copied. You'll put your own in at step 5.
4. Press **Commit changes**. The site publishes itself in a few minutes. You can watch it in the **Actions** tab, and its address is under **Settings**, **Pages**.

If the run fails, open it to see why. A mistake in `site.config.ts` is explained in words. If nothing runs at all, pick **Deploy to GitHub Pages** in the **Actions** tab and press **Run workflow**.

## 3. Make the database

1. In [Supabase](https://supabase.com/dashboard), press **New project**. The free plan is enough. Pick the region closest to your players, and keep the database password somewhere safe: the site never needs it.
2. When the project is ready, open its [SQL Editor](https://supabase.com/dashboard/project/_/sql/new).
3. Paste in the setup script and press **Run**. If it warns you that the script makes big changes, that's expected: go ahead.

<!-- copy-setup-sql -->

The script is every file in `supabase/migrations`, in order. There's a button that copies it on [the site's version of this page](https://3questionmarks.github.io/dnd-homebrew-builder/#/host), or you can run the files yourself one at a time, starting from the oldest. Run it only once: if it says something already exists, it has been run before.

## 4. Set up accounts

1. Open [Authentication, Sign In / Providers](https://supabase.com/dashboard/project/_/auth/providers), choose **Email**, turn **Confirm email** off and save. Players have usernames, not email addresses, so there's nothing to confirm.
2. Open [Authentication, Hooks](https://supabase.com/dashboard/project/_/auth/hooks) and add a **Before User Created** hook. Choose **Postgres**, the schema `private` and the function `before_user_created`, and turn it on. This is what checks the sign-up code, which keeps strangers from filling up your free database. **Without it, anyone can make an account.**
3. In the SQL Editor, choose the code your players will need. Use one of your own, at least 8 characters long:

```
select private.set_signup_code('a-long-code');
```

## 5. Connect the site to it

1. In Supabase, open [Settings, API Keys](https://supabase.com/dashboard/project/_/settings/api-keys) and copy the **publishable key**. It starts with `sb_publishable_`. **Never use the secret key**: your copy is public, and that key gives full control of the database.
2. Copy the project's URL as well. It's behind the **Connect** button at the top, and looks like `https://abcdefghijklmnop.supabase.co`.
3. Edit `site.config.ts` in your copy again, put them in as `url` and `key`, and commit.
4. When it has published, open your site and create an account with your code. Then try another with a wrong code, to check that it's refused.

5. In the SQL Editor, choose who reads the bug reports and suggestions players send with the **Feedback** button. They get a **Reports** page in the top bar. Use the username you just made.

```
select private.set_site_owner('your-username');
```

Send your players `<your site's address>/?join=a-long-code` to fill the code in for them.

## Looking after it

- **Quiet weeks:** Supabase pauses a free project after about a week with hardly any use, and emails you first. You can start it again from the Supabase dashboard for up to 90 days. A paused project can't be signed in to, but characters in people's browsers still work.
- **Pictures for the Deck of Many Things' cards:** add them in Settings > Display > Decks of cards. Everyone in your campaigns sees them. For everyone who uses the site to see them, run `select private.share_card_pictures('username');` in the SQL Editor. Only add pictures you may share.
- **Forgotten passwords:** there's no automatic reset. Run `select private.reset_player_password('username');` in the SQL Editor and pass on the new password it gives.
- **Closing sign-ups:** run `select private.set_signup_code(null);`. Existing accounts carry on.
- **Getting updates:** first compare `supabase/migrations` in [the original](https://github.com/3Questionmarks/dnd-homebrew-builder/tree/main/supabase/migrations) with yours. If it has files yours doesn't, run only those in the SQL Editor, in order. Then press **Sync fork** on your copy's front page.
- **Your own web address:** set it up under **Settings**, **Pages** in GitHub, and put it in `site.config.ts` as `domain`.
- **Your own content:** classes, species, feats, items and the rules are files in the `content` folder. [How they work](https://github.com/3Questionmarks/dnd-homebrew-builder/blob/main/content/README.md).

## Only on your own computer

With [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org) 22 or newer you can run it without hosting it anywhere. It opens at `http://localhost:5173`.

```
git clone https://github.com/3Questionmarks/dnd-homebrew-builder.git
cd dnd-homebrew-builder
npm install
npm run dev
```
