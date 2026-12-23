def get_active_user_list(user_list: list) -> list:
    """Gets the users that are active.

    Args:
        user_list: The users to filter.

    Returns:
        The active users.
    """
    return [user for user in user_list if user.is_active]


def get_user_count(user_list: list) -> int:
    """Counts the users.

    Args:
        user_list: The users to count.

    Returns:
        The number of users.
    """
    return len(user_list)
