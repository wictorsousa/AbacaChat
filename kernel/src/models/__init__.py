from pathlib import Path

from src.loader import load_module

_community = load_module(Path(__file__).with_name("community.model.py"), "community_model")

Community = _community.Community
CommunityCreate = _community.CommunityCreate
CommunityUpdate = _community.CommunityUpdate
