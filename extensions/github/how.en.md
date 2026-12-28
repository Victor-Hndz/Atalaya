1. Install [gh](https://cli.github.com), the GitHub tool, and sign in once with `gh auth login`.
2. Turn it on and choose the repository.
3. Put the id of the card, such as `T-12`, in the branch or in the title of the pull request. They are linked on their own.

They are also linked on their own if the branch is the one written on the card with the Git extension. By hand, write `#5` on the card, or paste the address of the pull request if it is from that repository: it is the only way for those from a fork.

Numbers repeat from one board to another. That is why `T-12` is not enough if another of your boards reads the same repository, nor if the board is only yours and the pull request is from another person: it is not linked, and the GitHub view tells you. To leave no doubt, set a **prefix** in the settings. With `ATA`, T-12 is named `ATA-12`, and only then it is linked on its own.

When the pull request opens, the card goes to the column with the role "in-review", if there is one; when merged, to "done". It only moves forward. If the CI fails or there are conflicts, the card is blocked with the reason and unblocked on its own. It never writes anything to GitHub.

Every two minutes it reads the 50 newest pull requests and, even if they are older, the ones linked with a card that is not done.

In **Versions**, inside the GitHub button, you see which pull requests and cards came out in each git tag with a version number, such as `v1.2.0`, and what is unreleased. To prepare the next one, put its number as a tag on the cards: you will see how many are left and, once it is out, which ones were left behind. Trial tags, such as `v1.2.0-rc.1`, do not count.

On a shared board you can tick **Only for me** in its settings: you see it, and nothing changes on the cards of the others.
