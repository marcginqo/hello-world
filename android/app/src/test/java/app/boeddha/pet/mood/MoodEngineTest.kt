package app.boeddha.pet.mood

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MoodEngineTest {
    private fun at(h: Int, m: Int = 0) = h * 60 + m
    private fun inputs(
        minute: Int = at(15),
        steps: Int? = 5000,
        screen: Int? = 60,
        petted: Long? = null,
    ) = PetInputs(minute, steps, screen, petted)

    @Test fun contentOnAnOrdinaryAfternoon() =
        assertEquals(Mood.CONTENT, MoodEngine.decide(inputs()))

    @Test fun sleepyAtNightEvenAfterAWalk() =
        assertEquals(Mood.SLEEPY, MoodEngine.decide(inputs(minute = at(23), steps = 12000)))

    @Test fun sleepyBeforeWakeTime() =
        assertEquals(Mood.SLEEPY, MoodEngine.decide(inputs(minute = at(6, 59))))

    @Test fun awakeAtWakeTime() =
        assertEquals(Mood.CONTENT, MoodEngine.decide(inputs(minute = at(7))))

    @Test fun lovedForAnHourAfterPetting() {
        assertEquals(Mood.LOVED, MoodEngine.decide(inputs(petted = 0)))
        assertEquals(Mood.LOVED, MoodEngine.decide(inputs(petted = 59)))
        assertEquals(Mood.CONTENT, MoodEngine.decide(inputs(petted = 60)))
    }

    @Test fun lovedBeatsZoomies() =
        assertEquals(Mood.LOVED, MoodEngine.decide(inputs(steps = 9000, petted = 5)))

    @Test fun zoomiesAtTheStepGoal() =
        assertEquals(Mood.HAPPY, MoodEngine.decide(inputs(steps = 8000)))

    @Test fun zoomiesBeatBoredom() =
        assertEquals(Mood.HAPPY, MoodEngine.decide(inputs(steps = 8000, screen = 300)))

    @Test fun boredAfterFourHoursOfScreenTime() {
        assertEquals(Mood.BORED, MoodEngine.decide(inputs(screen = 241)))
        assertEquals(Mood.CONTENT, MoodEngine.decide(inputs(screen = 240)))
    }

    @Test fun restlessWithFewStepsInTheAfternoon() {
        assertEquals(Mood.RESTLESS, MoodEngine.decide(inputs(minute = at(14), steps = 1999)))
        assertEquals(Mood.CONTENT, MoodEngine.decide(inputs(minute = at(13, 59), steps = 500)))
    }

    @Test fun missingDataSkipsThoseRules() =
        assertEquals(Mood.CONTENT, MoodEngine.decide(inputs(minute = at(18), steps = null, screen = null)))

    @Test fun sleepWindowThatDoesNotCrossMidnight() {
        assertTrue(MoodEngine.isAsleep(at(1), bedtime = at(0, 30), wake = at(8)))
        assertFalse(MoodEngine.isAsleep(at(23), bedtime = at(0, 30), wake = at(8)))
    }

    @Test fun nightSceneryFromEightPm() {
        assertTrue(MoodEngine.isNight(at(20), at(22), at(7)))
        assertFalse(MoodEngine.isNight(at(19, 59), at(22), at(7)))
    }
}
