# Design rules

What WentWell promises about who is who, and who can do what. A change that breaks one of these changes this page first.

## Organisations, teams and people

1. An **organisation** has teams. A **team** belongs to one organisation, and has **members**.
2. Nobody joins an organisation by itself: you're in it by being in one of its teams, or by being one of its admins. A person can be in many teams and organisations.
3. Some people are **admins**, at two levels:
   - **Team admins** add and remove their own team's members, and choose its admins.
   - **Organisation admins** do that for every team, create teams, choose the organisation's admins, and remove people from the whole organisation.
4. An organisation always has at least one admin. A team needn't, because the organisation's admins can manage it.
5. Anyone can leave a team.

## Adding and removing people

6. Admins add people by GitHub username, before or after they first sign in, or share the team's invite link.
7. People are matched by GitHub's permanent ID, not their username, which can change hands.
8. When an admin removes someone, the invite links of the teams they're removed from are replaced, so they can't come back with an old one.
9. Removing someone keeps what they wrote.

## Who sees what

10. A team's retros can be read by its members and the organisation's admins. Other teams can't see them. The app says so where people write comments.
11. Organisation admins who aren't in a team can read its retros but not take part. To take part they add themselves, which the team can see.
12. Comments are hidden from everyone but their author until the meeting starts. That includes admins.
13. The author of an anonymous comment is never shown to anyone, including admins.
