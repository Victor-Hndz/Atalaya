# Trying Azure DevOps for real

The tests use recorded answers of `az`. This is how to try the `azure-prs` extension with a real Azure DevOps, before a release that changes it. About 40 minutes the first time, 15 once the project exists. Everything Atalaya does there is reading; what is created is created by the person.

Use an organization made for this, never the one of a company: the test closes pull requests, creates tags and leaves work items.

## What is needed, once

1. The Azure CLI with its extension, and a session. The person signs in, not the AI:

   ```
   winget install Microsoft.AzureCLI
   az extension add --name azure-devops
   az login --allow-no-subscriptions
   ```

2. At <https://dev.azure.com>, an organization and a private project called `Prueba`, with a Git repository called `Tienda`.
3. In that repository, `main` with these files, and then the tag `test-Web-0.1`:

   | File | Why |
   |---|---|
   | `Tienda.Web/app.txt` | The piece `Web` |
   | `Tienda.Web.Tests/app.txt` | Must not count as a piece |
   | `Tienda.Comun/app.txt` | A library: it has no tags of its own, so it must not count as a piece either |
   | `azure-pipelines.yml` | "Deploys" each tag without doing anything |

   ```yaml
   trigger:
     branches: { exclude: ['*'] }
     tags: { include: ['test-*', 'prod-*'] }
   jobs:
     - job: deploy
       pool: server   # without an agent
       steps:
         - task: Delay@1
           inputs: { delayForMinutes: '0' }
   ```

   Create the pipeline from that file. If the organization does not let it run, its builds end as failed: that is step 7, and step 6 is left untried.
4. Three work items assigned to yourself: two open, one of them with accents and an `ñ` in its title, and one closed.
5. A branch `feature/carrito` with a commit that changes the three folders, and its pull request to `main`, created by yourself. And a branch `feature/otra`, pushed, with a commit and no pull request.

## The test

```
node dev/demo.js --azure https://dev.azure.com/<organization> --proyectos "Prueba"
```

It works on made-up data in `$TEMP`, never on the boards of the person. Before starting it checks that `az` is there, that it receives each argument as it was written and that there is a session, and it stops saying what is missing. Then it says each call to `az` and how long it took, and refuses any that is not a read. Its output has no titles.

In the page, on the board "Demo Azure":

| | Do | It must |
|---|---|---|
| 1 | "Search Azure" | Show the pull request and the two open work items, not the closed one, with the accents right and links that open Azure |
| 2 | Create a card from a work item, and search again | Say that it is already linked, and to which card |
| 3 | Link the pull request to "Carrito entre sesiones" | Move the card to "En revisión". In "PRs", only the piece `Web` |
| 4 | Give an epic that pull request (`PR-n`). In it, a card in "En curso" with the branch `feature/otra` and the short hash of its commit; "Read now". Then the hash of the commit of `feature/carrito` | Say first that the commit is pushed (with an invented hash, that it is not). Then add the card to the pull request on its own, and move it |
| 5 | Make `main` change the same line, and "Read now". Then solve it | Block the card for merge conflicts, and unblock it |
| 6 | Complete the pull request. Then tag `main` with `test-Web-1.0`, and later with `prod-Web-1.0`, reading each time | Move the card to "Integrada", list the deployment in `test` without moving it, and with `prod`, move it to done |
| 7 | With another pull request, make the pipeline fail for its tag | Block the card for a failed deployment, until another one of the same piece and environment ends well |
| 8 | Move a card back by hand and read again | Take it forward again. A card with a block written by hand keeps its text |
| 9 | In the settings, as the pattern of the tags, `^((.+)+)+!$`; "Read now" with a pull request completed and built | Say that the pattern takes too long, and go on answering |
| 10 | In the settings, as organization, `https://example.com` | Refuse it before calling `az`, with no link to that site |
| 11 | `az logout`, and "Read now" | Say why it cannot read, and neither move nor block anything |

When it ends, Ctrl+C deletes the data of the demo. In Azure, the project can stay for the next time. Write what was tried and what failed on the card of the release, and any answer of Azure that surprised us, as a recorded one in `extensions/azure-prs/azure-prs.test.js`.

Not covered: two people with different access on a shared board. It needs a second Azure account without access to the project, on another computer or another Windows account: with "Only for me" and without it, each one must see only what their session can read.
