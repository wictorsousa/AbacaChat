# User

| Campo | Tipo |
|-------|------|
| nickname | String |
| handle | String |
| email | String |
| password | String |
| description | Text |
| gender | Gender |
| pronouns | Pronoun |
| profile | Blob |
| banner | Blob |
| slug | String |
| created_at | Timestamp |
| updated_at | Timestamp |
| deleted_at | Timestamp |

# Following

| Campo | Tipo |
|-------|------|
| follower | User |
| following | User |
| notify | Bool |
| created_at | Timestamp |
| updated_at | Timestamp |
| deleted_at | Timestamp |

# Topic

| Campo | Tipo |
|-------|------|
| name | String |
| handle | String |
| description | Text |
| icon | Blob |
| slug | String |
| created_at | Timestamp |
| updated_at | Timestamp |
| deleted_at | Timestamp |
| followers_count | Integer |
| parent | Topic |

# Interest

| Campo | Tipo |
|-------|------|
| user | User |
| topic | Topic |
| created_at | Timestamp |
| updated_at | Timestamp |
| deleted_at | Timestamp |

# Community

| Campo | Tipo |
|-------|------|
| nickname | String |
| handle | String |
| description | Text |
| profile | Blob |
| banner | Blob |
| slug | String |
| created_at | Timestamp |
| updated_at | Timestamp |
| deleted_at | Timestamp |
| user_count | Integer |
| owner | User |

# Community_Topic

| Campo | Tipo |
|-------|------|
| community | Community |
| topic | Topic |
| created_at | Timestamp |
| updated_at | Timestamp |
| deleted_at | Timestamp |

# Post

| Campo | Tipo |
|-------|------|
| title | String |
| content | Text |
| poll | Poll |
| sensitive_content | Bool |
| comment_enabled | Bool |
| community | Community |
| slug | String |
| created_at | Timestamp |
| updated_at | Timestamp |
| deleted_at | Timestamp |

# Message

| Campo | Tipo |
|-------|------|
| content | Text |
| files | Blob |
| sensitive_content | Bool |
| post | Post |
| created_at | Timestamp |
| updated_at | Timestamp |
| deleted_at | Timestamp |

# Message_Chain

| Campo | Tipo |
|-------|------|
| replied | Message |
| replying | Message |
| created_at | Timestamp |
| updated_at | Timestamp |
| deleted_at | Timestamp |

# Reaction

| Campo | Tipo |
|-------|------|
| user | User |
| reactable_type | ReactableEntityEnum |
| reactable_id | UUID |
| reaction_type | ReactionTypeEnum |
| created_at | Timestamp |
| updated_at | Timestamp |
| deleted_at | Timestamp |

# Membership

| Campo | Tipo |
|-------|------|
| user | User |
| community | Community |
| created_at | Timestamp |
| updated_at | Timestamp |
| deleted_at | Timestamp |
