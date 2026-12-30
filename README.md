# Nordic TV competitor overview

A local dashboard comparing Samsung, LG, TCL and Hisense TVs in Sweden, Norway, Finland, Denmark and Iceland: advertising, test reviews and awards.

No licence is given to use, copy or share this project. It is not affiliated with, or approved by, Samsung, LG, TCL, Hisense, Google or Meta.

## Run it

Needs Node.js 22 or newer.

```
npm install
npm start
```

A fresh copy has no data. Press **Refresh** in the dashboard to fetch it: reviews and awards work straight away, ads need **Connect** first.

Open http://localhost:4173. The page is only reachable from this computer.

## Make a release

GitHub builds the installers for Windows and both kinds of Mac, starts each app once to check it, and puts the files in a draft release.

```
npm run refresh         if the installers should have fresh data
npm run data:upload     uploads the data, which is not in the code
npm version minor       raises the version, commits and makes the tag
git push --follow-tags  starts the build
```

Follow the build under **Actions** on GitHub. When it is done, open **Releases**, check the draft and press **Publish release**. To try a build without a release, open Actions > Release and press **Run workflow**.

The data goes to a release called `data`. It needs the GitHub CLI (`gh auth login`). Anyone who can see the repository can download the data.

## Public site

```
npm run site            builds the site in dist/site, to look at first
npm run site:publish    uploads the data and publishes the site on GitHub Pages
```

The site shows the figures you have collected. It never contains your Meta token, your Google Cloud project or prices you have changed in your own dashboard.

Under **Collect your own**, a visitor can use their own access to Google and Meta to collect fresh ad figures for the same brands and countries. This runs in the visitor's browser, with the same code as the dashboard (`public/collect`). Nothing is sent to the site's owner. The figures, the Google project and client ID, filters and prices are saved in that browser. The Google login is never saved, and the Meta token only if the visitor chooses to. Reviews and awards cannot be collected there, because the test sites do not let other web pages read them.

It is only updated when you publish it. The code it uses is what is on `main`, so push first. Set it up once under **Settings > Pages** on GitHub: choose **GitHub Actions** as the source. On the free plan the repository must be public.

## Windows app

`npm run dist` on a PC makes `dist/Nordic TV Overview Installer.exe`, with `Windows guide.html` next to it for the person who installs it. Setting up a PC for development is described in `docs/develop-windows.html`.

Packages include the data in `data`, so refresh first. They are always built from a cleaned copy, so they never hold your Meta token or Google Cloud project. `npm run zip:source` makes a zip of the source code in the same way.

## Mac app

The easiest way is to send the `.dmg` file and `Mac guide.html` from a release. Without a release, run `npm run zip:mac` and send them `dist/Nordic TV Overview Setup.zip`. It holds a step-by-step guide, `START HERE.html`, written for people without developer tools (source: `docs/mac-guide.html`). The zip has the current data but no Meta token and no Google Cloud project.

On a Mac with Node.js 22.12 or newer:

```
npm install
npm run install:mac    builds the app and puts it in Applications
npm run dist           makes a .dmg to give to others
npm run app            runs the app without building it
```

The app is not signed with an Apple Developer certificate. If you send a finished `.dmg` to another Mac, macOS blocks it the first time: go to System Settings > Privacy & Security and press "Open Anyway".

The app keeps its own settings, token and data. Find them with File > Show Settings and Data Folder. The first start copies in the data the app was built with. Later builds never replace files that are already there.

## Reports

Press **Save report** to save one HTML file. Anyone can open it in a browser, also offline, and its filters, tooltips and tables work. It starts with the filters and cost assumptions you had when saving. It holds a copy of the data (about 4 MB) but no token.

This also works on the public site. A visitor who has collected their own figures gets a report with those, and the published figures for the rest. The visitor's browser makes the file, so nothing is sent to the site's owner.

## Refresh the data

Nothing refreshes by itself. Press **Refresh** next to a source, or **Refresh all**, at the top of the page. The same can be done from the command line:

```
npm run refresh            all sources
npm run refresh:google     Google ads (Search, YouTube and other)
npm run refresh:meta       Facebook and Instagram ads
npm run refresh:reviews    test reviews
npm run refresh:awards     awards
```

After a command-line refresh, reload the page. If a source fails, its previous data stays and the top of the page says so.

## Google ads

Google ads come from Google's public BigQuery dataset, read with your own Google Cloud login. You need the Google Cloud CLI and `gcloud auth login`.

Press **Connect** next to Google ads to set the Google Cloud project the query runs in. It is saved in `config/local.json` on this computer. Each refresh reads about 92 GB, and Google gives 1,000 GB free each month, so about ten refreshes. In a project without billing, Google refuses queries above the free amount instead of charging. In a project with billing, extra queries cost money. `maxGB` stops any single query from reading more than that.

The accounts counted for each brand are set by `googleAdvertisers` in `config/brands.json`.

## Connect Meta

Meta data comes from the official Ad Library API, which needs a token of your own.

1. Go to https://www.facebook.com/ads/library/api and follow the steps. Meta asks you to confirm your identity, which can take a few days.
2. Create an app at https://developers.facebook.com, using the same Facebook account.
3. Open https://developers.facebook.com/tools/explorer, choose your app, choose "User Token" and press "Generate Access Token". An app token (`number|letters`) does not work.
4. Press **Connect** next to Meta ads at the top of the page and paste the token. It is saved in `.env` on this computer.

Explorer tokens last an hour or two. In the Access Token Debugger (https://developers.facebook.com/tools/debug/accesstoken) you can extend one to about 60 days. If the refresh says Meta refused the request, create a new one. Meta lists ordinary ads only if they reached someone in the EU. Ads shown only in Norway or Iceland are therefore missing, and reach is not published there.

For more exact matching, add the brands' Facebook page IDs to `metaPageIds` in `config/brands.json`. Without them, the brands' pages are found with a few searches and kept when the page name matches the brand. After that, all ads from those pages are read.

## What the figures mean

- **Spend is an estimate.** Neither Google nor Meta publishes what commercial advertisers pay. The dashboard multiplies published volume by cost assumptions, which you can edit on the page or in `config/assumptions.json`.
- **Google impressions are ranges**, and new ads have none until Google publishes them.
- **Google figures cover more than TVs.** The dataset has no ad text or landing page, only Google's own topic label. Ads labelled "Internet & Telecom" are left out, because they are mostly for phones. The "Consumer electronics" filter also holds other electronics, including some phones that Google does not label as such.
- **Volume is scaled to the last 12 months.** Google counts an ad's whole life, so older ads are scaled by the days inside the window, assuming an even pace.
- **Only the brands' own accounts are counted.** Ads that agencies run under their own name are missing. TCL is affected most and is far too low. LG includes the agency GIIR.
- **Meta figures cover TV ads only**, picked out by the words in the ad (`public/collect/classify.js`).
- **Retailers' ads are not counted.**

## Sources

| Data | Source |
| --- | --- |
| Google ads | Google Ads Transparency Center, BigQuery table `bigquery-public-data.google_ads_transparency_center.creative_stats` |
| Meta ads | Meta Ad Library API |
| Reviews | Ljud & Bild (Nordic), TechRadar, What Hi-Fi? |
| Awards | EISA, Ljud & Bild, What Hi-Fi?, T3 |

Review and award pages are only read where the site's robots.txt allows it. Only the score, model, date and link are stored.

When new award editions come out, add the What Hi-Fi? and T3 links to `config/awards.json`. EISA and Ljud & Bild are found automatically. Awards from other bodies can be added by hand under `manual`.

## Tests

```
npm test
```
