/// Voice cleanup stage that runs after normalization to mono 48 kHz f32 samples
/// and before the canonical WAV is written.
///
/// The default implementation is a no-op placeholder. A future noise-suppression
/// model can replace it without changing the recording, upload, or export flow.
pub trait VoiceCleanup: Send + Sync {
    /// Mutates normalized mono 48 kHz samples in place.
    ///
    /// Returning `Err` lets callers log the failure and continue with the
    /// uncleaned audio instead of losing the voice.
    fn cleanup(&self, samples: &mut Vec<f32>) -> Result<(), String>;
}

/// Placeholder cleanup stage that leaves normalized audio untouched.
#[derive(Debug, Default, Clone, Copy)]
pub struct NoopVoiceCleanup;

impl VoiceCleanup for NoopVoiceCleanup {
    fn cleanup(&self, _samples: &mut Vec<f32>) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct ScaleCleanup;

    impl VoiceCleanup for ScaleCleanup {
        fn cleanup(&self, samples: &mut Vec<f32>) -> Result<(), String> {
            for sample in samples {
                *sample *= 0.5;
            }
            Ok(())
        }
    }

    struct FailingCleanup;

    impl VoiceCleanup for FailingCleanup {
        fn cleanup(&self, _samples: &mut Vec<f32>) -> Result<(), String> {
            Err("model unavailable".to_string())
        }
    }

    #[test]
    fn noop_cleanup_leaves_samples_untouched() {
        let mut samples = vec![0.1, -0.2, 0.3];
        NoopVoiceCleanup.cleanup(&mut samples).expect("cleanup");
        assert_eq!(samples, vec![0.1, -0.2, 0.3]);
    }

    #[test]
    fn cleanup_stage_can_modify_samples() {
        let mut samples = vec![0.4, -0.8];
        ScaleCleanup.cleanup(&mut samples).expect("cleanup");
        assert_eq!(samples, vec![0.2, -0.4]);
    }

    #[test]
    fn cleanup_stage_can_report_failure() {
        let mut samples = vec![0.4];
        let error = FailingCleanup.cleanup(&mut samples).expect_err("error");
        assert_eq!(error, "model unavailable");
    }
}
