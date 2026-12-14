package app.gymrelay.shared.invite

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class InviteLinksTest {
    private val token = "xN7NM9P57p83QkNmXvHqc0YQiPVVnQzsRj3zOEgViJ0"

    @Test
    fun findsTheTokenInEveryFormAPersonMightPaste() {
        val inputs =
            listOf(
                token,
                "  $token  ",
                "http://localhost:3000/invite/$token",
                "https://app.example.com/invite/$token?utm=x",
                "https://192.168.1.5:3000/invite/$token#top",
                "gymrelay://invite?token=$token",
                "gymrelay://invite?foo=1&token=$token&bar=2",
                "<https://app.example.com/invite/$token>",
                "\"$token\"",
            )
        inputs.forEach { assertEquals(token, InviteLinks.tokenFrom(it), it) }
    }

    @Test
    fun refusesAnythingThatIsNotAWholeToken() {
        val bad =
            listOf(
                "",
                "   ",
                "hello",
                token.dropLast(1),
                token + "A",
                "https://example.com/invite/short",
                "https://example.com/invite/$token/extra-but-ok-for-path".replace("/extra-but-ok-for-path", "X"),
                "https://example.com/other/$token",
                "gymrelay://invite?token=${token.dropLast(1)}",
                "two words $token",
                "gymrelay://invite?token=$token\nSet-Cookie: x",
                "x".repeat(5000),
                "$token!",
            )
        bad.forEach { assertNull(InviteLinks.tokenFrom(it), it.take(40)) }
    }
}
