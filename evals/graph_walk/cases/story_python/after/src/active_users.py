def get_active_user_list(user_list: list) -> list:
    """Gets the users that are active and not deleted.

    Args:
        user_list: The users to filter.

    Returns:
        The users that are active and not deleted.
    """
    return [user for user in user_list if user.is_active and not user.is_deleted]


def get_user_count(user_list: list) -> int:
    """Counts the users.

    Args:
        user_list: The users to count.

    Returns:
        The number of users.
    """
    return len(user_list)
