<script setup lang="ts">
import { RouterView } from 'vue-router'
import Sidebar from './components/layout/Sidebar.vue'
import RefreshBar from './components/layout/RefreshBar.vue'
</script>

<template>
  <div class="min-h-screen bg-bg text-text">
    <a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[200] focus:bg-surface focus:text-text focus:px-3 focus:py-2 focus:rounded">跳到主内容</a>
    <Sidebar />
    <main id="main" tabindex="-1" class="md:ml-[216px] h-screen overflow-y-auto overflow-x-hidden">
      <RefreshBar />
      <div id="route-content">
        <RouterView v-slot="{ Component, route }">
          <Transition name="editorial-fade" mode="out-in">
            <component :is="Component" :key="route.path" />
          </Transition>
        </RouterView>
      </div>
    </main>
  </div>
</template>
