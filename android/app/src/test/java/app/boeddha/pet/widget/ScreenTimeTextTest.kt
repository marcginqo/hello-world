package app.boeddha.pet.widget

import org.junit.Assert.assertEquals
import org.junit.Test

class ScreenTimeTextTest {
    @Test fun minutesOnly() = assertEquals("45 min", screenTimeText(45))
    @Test fun zeroMinutes() = assertEquals("0 min", screenTimeText(0))
    @Test fun wholeHours() = assertEquals("2 h", screenTimeText(120))
    @Test fun hoursAndMinutes() = assertEquals("4 h 5 min", screenTimeText(245))
}
