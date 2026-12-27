1. Install [gh](https://cli.github.com), the GitHub tool, and sign in once with `gh auth login`.
2. Turn it on and choose the repository.
3. Put the id of the card, such as `T-12`, in the branch or in the title of the pull request. They are linked on their own.

They are also linked on their own if the branch is the one written on the card with the Git extension. By hand, write `#5` on the card: it is the only way for pull requests from a fork.

When the pull request opens, the card goes to the column with the role "in-review", if there is one; when merged, to "done". It only moves forward. If the CI fails or there are conflicts, the card is blocked with the reason and unblocked on its own. It never writes anything to GitHub.

On a shared board you can tick **Only for me** in its settings: you see it, and nothing changes on the cards of the others.
