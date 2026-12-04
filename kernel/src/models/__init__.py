from pathlib import Path

from src.loader import load_module

_models_dir = Path(__file__).resolve().parent

_community = load_module(_models_dir / "community.model.py", "community_model")
_post = load_module(_models_dir / "post.model.py", "post_model")
_message = load_module(_models_dir / "message.model.py", "message_model")
_message_chain = load_module(_models_dir / "message_chain.model.py", "message_chain_model")
_membership = load_module(_models_dir / "membership.model.py", "membership_model")

Community = _community.Community
CommunityCreate = _community.CommunityCreate
CommunityUpdate = _community.CommunityUpdate

PollOptionInput = _post.PollOptionInput
PollCreate = _post.PollCreate
PollOptionResult = _post.PollOptionResult
PollView = _post.PollView
PollVoteCreate = _post.PollVoteCreate
Post = _post.Post
PostCreate = _post.PostCreate
PostUpdate = _post.PostUpdate

Message = _message.Message
MessageCreate = _message.MessageCreate
MessageUpdate = _message.MessageUpdate
MessageChain = _message_chain.MessageChain
Membership = _membership.Membership

__all__ = [
    "Community",
    "CommunityCreate",
    "CommunityUpdate",
    "Membership",
    "Message",
    "MessageChain",
    "MessageCreate",
    "MessageUpdate",
    "PollCreate",
    "PollOptionInput",
    "PollOptionResult",
    "PollView",
    "PollVoteCreate",
    "Post",
    "PostCreate",
    "PostUpdate",
]
