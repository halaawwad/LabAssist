export const RecordingPresets={HIGH_QUALITY:{}}
export const requestRecordingPermissionsAsync=async()=>({granted:true})
export const setAudioModeAsync=async()=>{}
export const useAudioPlayer=()=>({play(){},pause(){}})
const recorder={uri:'file://voice.m4a',prepareToRecordAsync:async()=>{},record(){},stop:async()=>{},getStatus:()=>({isRecording:false})}
export const useAudioRecorder=()=>recorder
