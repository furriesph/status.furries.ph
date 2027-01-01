# Code map: Files at the top of the repository

[Back to the list](README.md)

### [.env.example](../../.env.example)

A template of the public settings for status.furries.ph, the page that shows whether Furries PH services are working. Developers copy it when they run or build the site. Everything here can be seen by visitors, so no secrets belong in it.

### [.env.monitor.example](../../.env.monitor.example)

A template of the private settings for the program that checks every service for status.furries.ph. Developers fill in their own copy. The real copy stays off the code store, because it holds keys to other services.

### [.gitattributes](../../.gitattributes)

Tells Git, the tool that keeps the history of the code, how to treat the files in this project. It keeps line endings the same for everyone, whatever computer they use, and has no effect on the live site.

### [.gitignore](../../.gitignore)

This file lists the files and folders that Git, the tool that records code history, must leave out of the shared project. It keeps downloaded, generated and private files on each developer's own computer, away from the status.furries.ph code that everyone shares.

### [pnpm-lock.yaml](../../pnpm-lock.yaml)

(No comments can be added to this file.)

### [react-router.config.ts](../../react-router.config.ts)

These are the settings for React Router, the tool that builds the pages of status.furries.ph. They make it a site of ready-made files that needs no server of its own.

### [tsconfig.json](../../tsconfig.json)

Settings for TypeScript, the tool that checks the status site's code for mistakes before it goes live. It covers the code behind status.furries.ph, the site that shows whether Furries PH services are up. It changes how code is checked, not what visitors see.

### [vite.config.ts](../../vite.config.ts)

Settings for Vite, the tool that turns this project's code into the finished status.furries.ph website. Only developers and the build process use it. Visitors who check whether Furries PH services are up get the finished result.
