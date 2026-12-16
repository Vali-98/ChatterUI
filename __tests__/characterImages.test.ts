import { createImageId, getCardImageUri } from '../lib/state/characters/images'
import { FileOperations } from '../lib/utils/file'

jest.mock('expo-file-system', () => ({ Paths: { document: { uri: '/document/' } } }))
jest.mock('../lib/utils/file', () => ({
    FileOperations: {
        fileExists: jest.fn(() => false),
        copyFile: jest.fn(),
        deleteFile: jest.fn(),
    },
}))

test('image allocations remain unique across batches before files exist, even when the clock falls behind', () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(100)
    try {
        expect([createImageId(), createImageId(), createImageId()]).toEqual([100, 101, 102])

        clock.mockReturnValue(101)
        expect([createImageId(), createImageId()]).toEqual([103, 104])

        jest.mocked(FileOperations.fileExists).mockImplementation(
            (uri) => uri === getCardImageUri(105)
        )
        expect(createImageId(106)).toBe(107)

        clock.mockReturnValue(99)
        expect(createImageId()).toBe(108)
    } finally {
        clock.mockRestore()
    }
})
