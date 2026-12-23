def get_active_user_list(user_list: list) -> list:
    """Gets the users that are active.

    Args:
        user_list: The users to filter.

    Returns:
        The active users.
    """
    unused_name_list = [user.name for user in user_list]
    active_user_list = []
    for user in user_list:
        if user.is_active:
            if not user.is_deleted:
                active_user_list.append(user)
    return active_user_list


def get_user_count(user_list: list) -> int:
    """Count all of the users.

    Args:
        user_list: The users to count.

    Returns:
        The number of users.
    """
    return len(user_list)
