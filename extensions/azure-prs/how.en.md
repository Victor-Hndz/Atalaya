1. Install [az](https://learn.microsoft.com/en-us/cli/azure/install-azure-cli), the Azure tool, with its `azure-devops` extension, and sign in with `az login`.
2. Turn it on and, in its settings, write your organization and your projects. On a shared board only those projects are read, and each person reads with their own session: the others get what is linked, the moves and the blocks, not what you read.

**Search Azure** brings your active pull requests and your open work items, to link them or create their card. Linked cards move on their own and are blocked, with the reason, if there are conflicts, a policy rejects it or a deployment fails. They move once for each change of their pull request: if you put one back in another column, it stays there until the next change. It never writes anything to Azure.

On a shared board you can tick **Only for me** in its settings: you see how what is linked is going, but it does not move or block cards. What you link yourself is still seen by everyone.
