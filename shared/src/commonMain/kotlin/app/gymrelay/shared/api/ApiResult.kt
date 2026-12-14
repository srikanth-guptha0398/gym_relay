package app.gymrelay.shared.api

/** Why a call did not give an answer, in terms a screen can act on. */
enum class FailureKind {
    /** The sign-in is not (or no longer) valid. */
    UNAUTHENTICATED,
    FORBIDDEN,
    NOT_FOUND,
    CONFLICT,
    VALIDATION,
    RATE_LIMITED,

    /** The server answered with an error of its own. */
    UNAVAILABLE,

    /** No answer at all: no connection, a timeout, a dead network. */
    OFFLINE,
    OTHER,
}

sealed interface ApiResult<out T> {
    data class Ok<T>(val value: T) : ApiResult<T>

    data class Failed(
        val kind: FailureKind,
        val status: Int,
        val code: String,
        val message: String,
        /** A machine-readable refinement in the error details, for example "account_exists". */
        val detailCode: String? = null,
    ) : ApiResult<Nothing>
}

inline fun <T, R> ApiResult<T>.map(transform: (T) -> R): ApiResult<R> =
    when (this) {
        is ApiResult.Ok -> ApiResult.Ok(transform(value))
        is ApiResult.Failed -> this
    }
