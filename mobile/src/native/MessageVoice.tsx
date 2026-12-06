import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioRecorder } from 'expo-audio';
import { AppText, Button } from '@/components';

export function VoicePlayback({uri}:{uri:string}) {
  const player=useAudioPlayer(uri);
  return <View style={{flexDirection:'row'}}><Button title="Play voice" onPress={()=>player.play()}/><Button title="Pause voice" onPress={()=>player.pause()}/></View>;
}

export function VoiceComposer({onVoice,onError,onRecording}:{onVoice:(voice:{uri:string;durationMs:number}|null)=>void;onError:()=>void;onRecording:(recording:boolean)=>void}) {
  const recorder=useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording,setRecording]=useState(false),[uri,setUri]=useState('');
  const started=useRef(0),alive=useRef(true),busy=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(recorder.getStatus().isRecording)void recorder.stop().catch(()=>{});void setAudioModeAsync({allowsRecording:false}).catch(()=>{});};},[recorder]);
  const start=async()=>{if(busy.current)return;busy.current=true;onRecording(true);try{const permission=await requestRecordingPermissionsAsync();if(!permission.granted)throw Error();await setAudioModeAsync({allowsRecording:true,playsInSilentMode:true});await recorder.prepareToRecordAsync();if(!alive.current)return;recorder.record();started.current=Date.now();setRecording(true);setUri('');onVoice(null);}catch{onRecording(false);onError();}finally{busy.current=false;}};
  const stop=async(cancel:boolean)=>{if(busy.current)return;busy.current=true;try{await recorder.stop();await setAudioModeAsync({allowsRecording:false});const result=recorder.uri;if(!cancel&&result){setUri(result);onVoice({uri:result,durationMs:Math.min(Date.now()-started.current,86400000)});}else{setUri('');onVoice(null);}setRecording(false);}catch{onError();setRecording(false);}finally{onRecording(false);busy.current=false;}};
  return <View>{recording?<View style={{flexDirection:'row'}}><Button title="Stop recording" onPress={()=>void stop(false)}/><Button title="Cancel recording" onPress={()=>void stop(true)}/></View>:<Button title="Record voice" onPress={()=>void start()}/ >}{uri&&<View><AppText>Voice preview</AppText><VoicePlayback uri={uri}/><Button title="Discard voice" onPress={()=>{setUri('');onVoice(null);}}/></View>}</View>;
}
